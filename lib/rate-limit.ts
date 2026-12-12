import type { NextRequest } from "next/server";

/** A small in-memory limiter for public sign-in forms (per server instance): `max` attempts per IP per window. */
export function ipLimiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: NextRequest) => {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > windowMs) hits.delete(k);
    return recent.length > max;
  };
}
