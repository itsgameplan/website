/** A refused request: `details` lists several problems, `importId` points at an earlier import of the same plan. */
export class PlanRequestError extends Error {
  constructor(message: string, public status: number, public details?: string[], public importId?: string) { super(message); }
}
export async function planApi<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try { response = await fetch(path, { cache: "no-store", ...init }); } catch { throw new PlanRequestError("Couldn't reach the server. Check your connection and try again.", 0); }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new PlanRequestError(body.error || `Request failed (${response.status}).`, response.status, body.details, body.importId);
  return body as T;
}
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
