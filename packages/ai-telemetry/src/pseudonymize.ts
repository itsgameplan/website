/**
 * A stable made-up reference (64 hex characters) for a user or session id, fit for `sessionRef`. Only someone with
 * the secret can link the two, so keep it on your server and don't send it to Gameplan. Without a secret the answer is
 * undefined: a plain hash of an email address is easily guessed back.
 */
export async function pseudonymize(value: string, secret: string): Promise<string | undefined> {
  try {
    if (typeof value !== "string" || !value || typeof secret !== "string" || !secret.trim()) return undefined;
    const text = new TextEncoder(), key = await crypto.subtle.importKey("raw", text.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, text.encode(value))), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch { return undefined; }
}
