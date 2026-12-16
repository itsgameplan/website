import { createHash } from "node:crypto";
import { PlanError } from "@/lib/planning/errors";

/**
 * Turns an uploaded document into plain text with numbered sections ("[S3] Payment pages"). Files are untrusted: size, page,
 * unpacked-size and text limits apply before and during reading, nothing in them is executed, fetched or rendered.
 */
export const MAX_FILE_BYTES = 10 * 1024 * 1024, MAX_PAGES = 200, MAX_TEXT = 400_000, MAX_UNPACKED = 60 * 1024 * 1024, MIN_LETTERS = 120;
export type Section = { key: string; title: string };
export type SourceText = { text: string; sections: Section[] };

export const digestOf = (v: string) => createHash("sha256").update(v).digest("hex");
const unreadable = (why: string) => new PlanError(`${why} Nothing was imported.`, 422);

/** Sum of the unpacked sizes a .docx declares, read from its directory, so a "zip bomb" is refused before unpacking. */
function unpackedSize(b: Buffer) {
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66_000); i--) if (b.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw unreadable("This Word document is damaged.");
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16), total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) throw unreadable("This Word document is damaged.");
    total += b.readUInt32LE(at + 24);
    at += 46 + b.readUInt16LE(at + 28) + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return total;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** mammoth's small, known HTML as Markdown-like text: headings, lists and table rows survive, everything else is dropped. */
export function htmlToText(html: string) {
  return html.replace(/<h([1-6])[^>]*>/g, (_, n) => `\n\n${"#".repeat(Number(n))} `).replace(/<li[^>]*>/g, "\n- ").replace(/<tr[^>]*>/g, "\n| ").replace(/<\/t[dh]>/g, " | ")
    .replace(/<\/(p|h[1-6]|ul|ol|table)>|<br\s*\/?>/g, "\n").replace(/<[^>]*>/g, "")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => { if (e[0] !== "#") return ENTITIES[e] ?? m; const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " "; })
    .replace(/\|\s*\n+\s*(?=[^\n|]*\|)/g, "| ");
}

/** Lines that repeat at the top or bottom of most pages (headers, footers, page numbers) carry no requirements. */
export function dropRepeats(pages: string[]) {
  if (pages.length < 3) return pages;
  // only page numbers may differ from page to page; "Phase 1" and "Phase 2" are content
  const shape = (l: string) => (/^\W*(page|seite|صفحة)?\W*\d+(\s*(of|\/|sur|de|من)\s*\d+)?\W*$/iu.test(l.trim()) ? "#" : l.trim());
  const seen = new Map<string, number>(), edges = (p: string) => { const l = p.split("\n").filter((x) => x.trim()); return new Set([...l.slice(0, 2), ...l.slice(-2)].map(shape)); };
  for (const p of pages) for (const l of edges(p)) seen.set(l, (seen.get(l) ?? 0) + 1);
  return pages.map((p) => { const own = edges(p); return p.split("\n").filter((l) => !(own.has(shape(l)) && l.trim().length < 120 && seen.get(shape(l))! >= Math.max(3, pages.length * 0.6))).join("\n"); });
}

async function readPdf(bytes: Uint8Array) {
  const { getDocumentProxy } = await import("unpdf");
  let doc;
  try { doc = await getDocumentProxy(bytes); }
  catch (error) { throw unreadable((error as Error)?.name === "PasswordException" ? "This PDF is protected with a password. Remove the password and upload it again." : "This PDF can't be opened. It may be damaged."); }
  try {
    if (doc.numPages > MAX_PAGES) throw new PlanError(`This PDF has ${doc.numPages} pages. The limit is ${MAX_PAGES}.`, 413);
    const pages: string[] = [], until = Date.now() + 45_000;
    let length = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      if (Date.now() > until) throw unreadable("This PDF takes too long to read. Upload a shorter version or paste its text.");
      const page = await doc.getPage(n), content = await page.getTextContent();
      let text = "";
      for (const item of content.items) if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
      pages.push(text);
      length += text.length;
      if (length > MAX_TEXT * 1.5) break; // refused below; no point in reading on
      page.cleanup();
    }
    const letters = pages.join("").match(/[\p{L}\p{N}]/gu)?.length ?? 0;
    if (letters < Math.max(MIN_LETTERS, doc.numPages * 30)) throw unreadable("This PDF has no readable text. It looks like a scan or images. Upload a version with selectable text, or paste the text.");
    return dropRepeats(pages).map((p, i) => `\n\n## Page ${i + 1}\n${p}`).join("");
  } finally { await doc.cleanup(); }
}

async function readDocx(bytes: Buffer) {
  if (unpackedSize(bytes) > MAX_UNPACKED) throw new PlanError("This Word document is too large once unpacked.", 413);
  const mammoth = (await import("mammoth")).default;
  try { return htmlToText((await mammoth.convertToHtml({ buffer: bytes }, { convertImage: mammoth.images.imgElement(async () => ({ src: "" })), includeEmbeddedStyleMap: false })).value); }
  catch { throw unreadable("This Word document can't be read. Save it again as .docx, or paste its text."); }
}

/** Cleans the text, checks there is enough of it, and numbers its sections so tasks can say where they come from. */
export function normalizeText(raw: string): SourceText {
  const clean = raw.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁠-⁩﻿]/g, "")
    .replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length > MAX_TEXT) throw new PlanError(`This document has ${clean.length.toLocaleString("en-US")} characters of text. The limit is ${MAX_TEXT.toLocaleString("en-US")}. Upload only the parts that describe the work.`, 413);
  const letters = clean.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  if (letters < MIN_LETTERS) throw unreadable("There is too little readable text to plan from.");
  if (letters / clean.replace(/\s/g, "").length < 0.5) throw unreadable("The text of this document can't be read reliably (too many unknown characters).");
  const sections: Section[] = [];
  const open = (title: string) => { const key = `S${sections.length + 1}`; sections.push({ key, title: title.slice(0, 200) }); return `[${key}] ${title}`; };
  const heading = (l: string) => /^#{1,6} +\S/.test(l) ? l.replace(/^#+ +/, "") : /^\d+(\.\d+)*[.)]? +\p{Lu}[^.!?]{2,78}$/u.test(l) || /^[^-*|.!?]{3,80}:$/.test(l) ? l.replace(/:$/, "") : null;
  // the document's own "[S1]" marks must not pass for ours
  const lines = clean.split("\n").map((l) => l.replace(/^\[(S\d+)\]/, "($1)"));
  const out: string[] = heading(lines[0]) ? [] : [open("Introduction")];
  for (const l of lines) { const title = heading(l); out.push(title && sections.length < 400 ? open(title) : l); }
  return { text: out.join("\n"), sections };
}

/** Reads an upload. JSON comes back as a plan (no AI needed), everything else as text. The content decides, not only the name. */
export async function readUpload(file: File): Promise<{ plan: unknown } | { source: SourceText }> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!["json", "pdf", "docx", "md", "markdown", "txt"].includes(ext)) throw new PlanError("Upload a JSON plan, or a PDF, Word (.docx), Markdown or text document.", 415);
  if (!file.size) throw new PlanError("This file is empty.", 422);
  if (file.size > MAX_FILE_BYTES) throw new PlanError("The file must be 10 MB or smaller.", 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (ext === "pdf") {
    if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw unreadable("This is not a PDF file.");
    return { source: normalizeText(await readPdf(new Uint8Array(bytes))) };
  }
  if (ext === "docx") {
    if (bytes.length < 30 || bytes.readUInt32LE(0) !== 0x04034b50) throw unreadable("This is not a Word .docx file.");
    return { source: normalizeText(await readDocx(bytes)) };
  }
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw unreadable("The file must be saved as UTF-8 text."); }
  return ext === "json" ? { plan: parseJson(text) } : readText(text);
}

export function parseJson(text: string): unknown {
  // other AI tools like to wrap JSON in a code fence
  const bare = text.trim().replace(/^﻿/, "").replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/, "$1");
  try { return JSON.parse(bare); }
  catch (error) { throw new PlanError("This is not valid JSON.", 422, { details: [(error as Error).message.slice(0, 200)] }); }
}
/** Pasted text: a structured plan when it is one, otherwise a brief. */
export function readText(text: string): { plan: unknown } | { source: SourceText } {
  return /^\s*(```(json)?\s*)?\{/.test(text) && text.includes('"schemaVersion"') ? { plan: parseJson(text) } : { source: normalizeText(text) };
}
