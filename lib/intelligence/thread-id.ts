/**
 * Turns whatever someone pastes for a Gmail thread into the thread ID the Gmail API uses (lowercase hex):
 * - the API ID itself, e.g. "18c2f4a9b7d3e1f0";
 * - the code at the end of a Gmail address, e.g. "FMfcgzQjhKcJKbXDjqDcXLbhvqRQQNWN";
 * - the whole address, e.g. "https://mail.google.com/mail/u/0/#inbox/FMfcgz…".
 *
 * Gmail's web codes are the text "thread-f:<number>" (or "f:<number>"), base64-encoded and then written in an
 * alphabet of 40 consonants. That number, in hex, is the API thread ID. Codes for some threads you started
 * ("thread-a:…") hold a different number that can't be turned into an API ID, so they return null.
 * Pure and dependency-free: used in the browser (settings card) and on the server (validation).
 */

const HEX_ID = /^[0-9a-f]{6,32}$/i;
const WEB_ALPHABET = "BCDFGHJKLMNPQRSTVWXZbcdfghjklmnpqrstvwxz";
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const WEB_CODE = /^[BCDFGHJKLMNPQRSTVWXZbcdfghjklmnpqrstvwxz]{16,80}$/;

/** "#inbox/FMfcgz…?compose=new" → "FMfcgz…"; anything else is returned trimmed. */
function lastSegment(input: string) {
  const text = input.trim();
  if (!/^https?:\/\//i.test(text) && !text.includes("#")) return text;
  const hash = text.includes("#") ? text.slice(text.indexOf("#") + 1) : text;
  const path = hash.split(/[?&]/)[0].replace(/\/+$/, "");
  return path.slice(path.lastIndexOf("/") + 1);
}

function decodeWebCode(code: string): string | null {
  const ZERO = BigInt(0), N40 = BigInt(40), N64 = BigInt(64);
  let n = ZERO;
  for (const ch of code) n = n * N40 + BigInt(WEB_ALPHABET.indexOf(ch));
  let b64 = "";
  while (n > ZERO) { b64 = B64[Number(n % N64)] + b64; n /= N64; }
  if (b64.length % 4 === 1) return null;
  let text: string;
  try { text = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")); } catch { return null; }
  const m = /^(?:thread-)?f:(\d{1,25})$/.exec(text);
  return m ? BigInt(m[1]).toString(16) : null;
}

/** The Gmail API thread ID for a pasted ID, web code or Gmail address; null when it can't be read. */
export function gmailThreadId(input: string): string | null {
  const value = lastSegment(input);
  if (HEX_ID.test(value)) return value.toLowerCase();
  if (WEB_CODE.test(value)) {
    const id = decodeWebCode(value);
    return id && HEX_ID.test(id) ? id : null;
  }
  return null;
}
