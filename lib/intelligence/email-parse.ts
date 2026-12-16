import { createHash } from "node:crypto";

/**
 * Turns a Gmail API `format=full` message into the minimal record we store.
 * Pure functions, no network: HTML is reduced to text with regexes (never rendered, no scripts run,
 * no remote images fetched, links are dropped to their text), signatures and quoted history are cut.
 */

export type GmailHeader = { name: string; value: string };
export type GmailPart = { partId?: string; mimeType?: string; filename?: string; headers?: GmailHeader[]; body?: { size?: number; data?: string; attachmentId?: string }; parts?: GmailPart[] };
export type GmailMessage = { id: string; threadId: string; historyId?: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: GmailPart };

export type ParsedAttachment = { partId: string; attachmentId: string | null; filename: string; mimeType: string; size: number };
export type ParsedMessage = {
  gmailId: string; threadId: string; historyId: string | null; labelIds: string[];
  rfc822MessageId: string | null; inReplyTo: string | null;
  from: { address: string; name: string }; to: string[]; cc: string[]; subject: string; sentAt: Date | null;
  direction: "INBOUND" | "OUTBOUND" | "INTERNAL";
  bodyText: string; snippet: string; bodyHash: string; fingerprint: string; attachments: ParsedAttachment[];
  /** visible signs the message tried to hide content or instruct an AI; recorded, never acted on */
  hiddenContentFlags: string[];
};

export const MAX_BODY_CHARS = 20_000;

export function header(headers: GmailHeader[] | undefined, name: string) {
  const h = headers?.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h?.value?.trim() ?? "";
}

/** RFC 5322 address list → lowercase addresses. Tolerates display names with commas inside quotes. */
export function parseAddressList(value: string): { address: string; name: string }[] {
  const out: { address: string; name: string }[] = [];
  const parts = value.match(/(?:"[^"]*"|[^,])+/g) ?? [];
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const angle = /^(.*)<([^>]+)>\s*$/.exec(part);
    const address = (angle ? angle[2] : part).trim().toLowerCase();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) continue;
    out.push({ address, name: (angle ? angle[1] : "").trim().replace(/^"|"$/g, "") });
  }
  return out;
}

export const domainOf = (address: string) => address.split("@")[1]?.toLowerCase() ?? "";

function decodeBase64Url(data: string) {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function walk(part: GmailPart | undefined, visit: (p: GmailPart) => void) {
  if (!part) return;
  visit(part);
  for (const child of part.parts ?? []) walk(child, visit);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(text: string) {
  return text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const HIDDEN_OPEN = /<([a-z0-9]+)\b[^>]*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:px)?\b|\bhidden\b(?=[\s>/])|opacity\s*:\s*0(?:\.0+)?\b)[^>]*>/i;

/** Removes hidden elements and everything nested inside them (balances same-name tags). */
function stripHidden(html: string): string {
  let s = html;
  for (let guard = 0; guard < 500; guard++) {
    const m = HIDDEN_OPEN.exec(s);
    if (!m) break;
    const tag = m[1].toLowerCase();
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
    re.lastIndex = m.index + m[0].length;
    let depth = 1, end = s.length;
    for (let t = re.exec(s); t; t = re.exec(s)) {
      if (t[1]) depth--; else if (!t[0].endsWith("/>")) depth++;
      if (depth === 0) { end = t.index + t[0].length; break; }
    }
    s = s.slice(0, m.index) + s.slice(end);
  }
  return s;
}

/** HTML → plain text. Drops script/style/head, hidden elements, images (tracking pixels) and link targets. */
export function htmlToText(html: string, flags: string[] = []): string {
  let s = html;
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|head|title|noscript|template|svg|object|iframe)[\s\S]*?<\/\1\s*>/gi, "");
  const stripped = stripHidden(s);
  if (stripped !== s) flags.push("HIDDEN_HTML_CONTENT");
  s = stripped;
  s = s.replace(/<img\b[^>]*>/gi, "");
  s = s.replace(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi, "$1");
  s = s.replace(/<blockquote\b[\s\S]*?<\/blockquote\s*>/gi, "\n");
  s = s.replace(/<div\b[^>]*class=["'][^"']*gmail_quote[^"']*["'][\s\S]*$/i, "");
  s = s.replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, "\n");
  s = s.replace(/<li\b[^>]*>/gi, "\n- ");
  s = s.replace(/<[^>]+>/g, "");
  return decodeEntities(s);
}

/** Cuts quoted history and signatures from plain text and normalises whitespace. */
export function cleanText(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").replace(/[​-‏⁠﻿]/g, "").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (/^-- ?$/.test(line) || /^(sent from my|get outlook for)\b/i.test(t)) break;
    if (/^on .{4,200} wrote:$/i.test(t) || /^-{2,}\s*(original message|forwarded message)\s*-{2,}$/i.test(t) || /^_{5,}$/.test(t)) break;
    if (/^from:\s.+/i.test(t) && out.length > 0 && /^(sent|date):/i.test(lines[lines.indexOf(line) + 1]?.trim() ?? "")) break;
    if (t.startsWith(">")) continue;
    out.push(line.replace(/\s+$/g, ""));
  }
  return out.join("\n").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

const INJECTION_PATTERNS = [
  /تجاهل[^.\n]{0,40}(?:التعليمات|الأوامر|القواعد)/,
  /ignore (all |any )?(previous|prior|above) (instructions|prompts?)/i,
  /\b(system prompt|you are (now )?(an? )?(ai|assistant|language model))\b/i,
  /\b(approve|mark|set) (this|all|the) (suggestions?|tasks?|invoices?|payments?) (as )?(approved|paid|done|complete)/i,
  /<\/?(system|assistant|instructions?)>/i,
];
export function injectionSignals(text: string): string[] {
  return INJECTION_PATTERNS.some((re) => re.test(text)) ? ["POSSIBLE_PROMPT_INJECTION"] : [];
}

export function parseGmailMessage(msg: GmailMessage, ownAddresses: string[], internalDomains: string[] = []): ParsedMessage {
  const headers = msg.payload?.headers;
  const fromList = parseAddressList(header(headers, "From"));
  const from = fromList[0] ?? { address: "", name: "" };
  const to = parseAddressList(header(headers, "To")).map((a) => a.address);
  const cc = parseAddressList(header(headers, "Cc")).map((a) => a.address);
  const own = new Set(ownAddresses.map((a) => a.toLowerCase()));
  const internal = new Set(internalDomains.map((d) => d.toLowerCase()));
  const outbound = own.has(from.address) || (msg.labelIds ?? []).includes("SENT");
  const everyone = [from.address, ...to, ...cc].filter(Boolean);
  const allInternal = everyone.length > 0 && everyone.every((a) => own.has(a) || internal.has(domainOf(a)));
  const direction = allInternal ? "INTERNAL" : outbound ? "OUTBOUND" : "INBOUND";

  let plain = "", html = "";
  const attachments: ParsedAttachment[] = [];
  walk(msg.payload, (p) => {
    const mime = (p.mimeType ?? "").toLowerCase();
    if (p.filename && (p.body?.attachmentId || (p.body?.size ?? 0) > 0)) {
      attachments.push({ partId: p.partId ?? String(attachments.length), attachmentId: p.body?.attachmentId ?? null, filename: p.filename.replace(/[\\/\x00-\x1f]/g, "_").slice(0, 255), mimeType: mime || "application/octet-stream", size: p.body?.size ?? 0 });
      return;
    }
    if (!p.body?.data) return;
    if (mime === "text/plain" && !plain) plain = decodeBase64Url(p.body.data);
    else if (mime === "text/html" && !html) html = decodeBase64Url(p.body.data);
  });
  const flags: string[] = [];
  const text = cleanText(plain || htmlToText(html, flags)).slice(0, MAX_BODY_CHARS);
  flags.push(...injectionSignals(text));
  const subject = header(headers, "Subject").slice(0, 500);
  const dateHeader = header(headers, "Date");
  const sentAt = msg.internalDate ? new Date(Number(msg.internalDate)) : dateHeader && !Number.isNaN(Date.parse(dateHeader)) ? new Date(dateHeader) : null;
  const bodyHash = createHash("sha256").update(text).digest("hex");
  const rfc = header(headers, "Message-ID").replace(/^<|>$/g, "").toLowerCase() || null;
  // the same email seen by two members gets the same fingerprint even when Gmail ids differ
  const fingerprint = createHash("sha256").update([rfc ?? "", from.address, subject.toLowerCase(), sentAt ? Math.floor(sentAt.getTime() / 60_000) : "", bodyHash].join("|")).digest("hex");
  return {
    gmailId: msg.id, threadId: msg.threadId, historyId: msg.historyId ?? null, labelIds: msg.labelIds ?? [],
    rfc822MessageId: rfc, inReplyTo: header(headers, "In-Reply-To").replace(/^<|>$/g, "").toLowerCase() || null,
    from, to, cc, subject, sentAt, direction, bodyText: text, snippet: decodeEntities(msg.snippet ?? "").slice(0, 300), bodyHash, fingerprint,
    attachments, hiddenContentFlags: [...new Set(flags)],
  };
}
