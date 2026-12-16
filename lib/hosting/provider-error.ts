/**
 * A failed call to GitHub or Cloudflare. The message is ours, safe to show and store: a provider's own text can contain
 * account details, so only its numeric error code is kept.
 */
export type ProviderErrorKind = "auth" | "missing" | "limited" | "temporary" | "rejected";
export class ProviderError extends Error {
  constructor(public provider: "GitHub" | "Cloudflare", public kind: ProviderErrorKind, message: string, public retryAfterMs = 0, public codes: number[] = []) { super(message); }
  /** waiting helps; otherwise somebody has to change something */
  get retryable() { return this.kind === "limited" || this.kind === "temporary"; }
}

const TIMEOUT_MS = 15_000;

/** fetch with a time limit, network failures and bad statuses turned into ProviderError. */
export async function callProvider(provider: "GitHub" | "Cloudflare", url: string, init: RequestInit, readCodes?: (body: unknown) => number[]) {
  let res: Response;
  try { res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch { throw new ProviderError(provider, "temporary", `${provider} could not be reached.`); }
  if (res.ok) return res;
  const codes = readCodes ? readCodes(await res.json().catch(() => null)) : [];
  const h = res.headers;
  const reset = Number(h.get("x-ratelimit-reset")) * 1000 - Date.now();
  const after = Number(h.get("retry-after")) * 1000;
  if (res.status === 429 || (res.status === 403 && (h.get("x-ratelimit-remaining") === "0" || after > 0))) {
    throw new ProviderError(provider, "limited", `${provider} asked us to slow down. It will be tried again.`, Math.min(3_600_000, Math.max(60_000, after || 0, h.get("x-ratelimit-remaining") === "0" ? reset || 0 : 0)), codes);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError(provider, "auth", `${provider} refused the connection. An admin needs to check it in Settings.`, 0, codes);
  if (res.status === 404 || res.status === 410) throw new ProviderError(provider, "missing", `${provider} no longer has this.`, 0, codes);
  if (res.status >= 500) throw new ProviderError(provider, "temporary", `${provider} is having problems. It will be tried again.`, 0, codes);
  throw new ProviderError(provider, "rejected", `${provider} did not accept the request${codes.length ? ` (code ${codes.join(", ")})` : ""}.`, 0, codes);
}
