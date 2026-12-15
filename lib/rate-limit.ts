import type { NextRequest } from "next/server";

const ipOf = (req: { headers: Headers }) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

/** A small in-memory limiter for public sign-in forms (per server instance): `max` attempts per IP per window. */
export function ipLimiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: NextRequest) => {
    const ip = ipOf(req);
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > windowMs) hits.delete(k);
    return recent.length > max;
  };
}

/**
 * Counts wrong passwords only, per server instance: `perSource` for one email from one address, and `perEmail` for
 * one email from anywhere. A correct password or a refused attempt never counts, so a stranger who knows someone's
 * email can't keep that person out with a handful of tries; the wide limit still stops guessing from many addresses.
 */
export function failureLimiter(perSource: number, perEmail: number, windowMs: number) {
  const failures = new Map<string, number[]>();
  const recent = (key: string, now: number) => (failures.get(key) ?? []).filter((t) => now - t < windowMs);
  const keys = (req: { headers: Headers }, email: string) => { const e = email.toLowerCase(); return { source: `${e} ${ipOf(req)}`, email: e }; };
  return {
    blocked(req: { headers: Headers }, email: string, now = Date.now()) {
      const k = keys(req, email);
      return recent(k.source, now).length >= perSource || recent(k.email, now).length >= perEmail;
    },
    failed(req: { headers: Headers }, email: string, now = Date.now()) {
      const k = keys(req, email);
      for (const key of [k.source, k.email]) failures.set(key, [...recent(key, now), now]);
      if (failures.size > 10_000) for (const [key, v] of failures) if (now - v[v.length - 1] > windowMs) failures.delete(key);
    },
  };
}
