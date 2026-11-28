import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import { hashPassword, randomPassword, verifyPassword } from "@/lib/passwords";
import { assets, storageConfigured } from "@/lib/storage";

/**
 * Demos (a link + an optional cover image) and the guests allowed to open them.
 * Each guest has their own email + password and their own access window (starts_at → ends_at).
 * Cover images live in the private `assets` bucket under demos/…, shown through short-lived presigned links.
 */

export type DemoGuest = { id: number; demoId: number; name: string; email: string; startsAt: string; endsAt: string; createdAt: string };
export type Demo = { id: number; title: string; url: string; description: string | null; imageUrl: string | null; createdAt: string; guests: DemoGuest[] };
/** what a guest sees after signing in */
export type GuestDemo = { title: string; url: string; description: string | null; imageUrl: string | null; endsAt: string };

export { DEMOS_SCHEMA } from "@/lib/demos-schema";

export class DemoError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_LINK_SECONDS = 60 * 60;

const imageUrl = async (key: string | null) => {
  if (!key || !storageConfigured()) return null;
  try { return await assets().url(key, { expiresIn: IMAGE_LINK_SECONDS }); } catch { return null; }
};

/** only http(s) links, so a demo can never be a javascript: URL */
export function cleanUrl(raw: unknown) {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch { return null; }
}

type DemoRow = { id: string; title: string; url: string; description: string | null; image_key: string | null; created_at: Date };
type GuestRow = { id: string; demo_id: string; name: string; email: string; password_hash: string; starts_at: Date; ends_at: Date; created_at: Date };
const toGuest = (g: GuestRow): DemoGuest => ({
  id: Number(g.id), demoId: Number(g.demo_id), name: g.name, email: g.email,
  startsAt: g.starts_at.toISOString(), endsAt: g.ends_at.toISOString(), createdAt: g.created_at.toISOString(),
});

export async function listDemos(): Promise<Demo[]> {
  const [demos, guests] = await Promise.all([
    pool.query<DemoRow>(`SELECT * FROM demo ORDER BY created_at DESC, id DESC`),
    pool.query<GuestRow>(`SELECT * FROM demo_guest ORDER BY starts_at ASC, id ASC`),
  ]);
  return Promise.all(demos.rows.map(async (d) => ({
    id: Number(d.id), title: d.title, url: d.url, description: d.description, createdAt: d.created_at.toISOString(),
    imageUrl: await imageUrl(d.image_key),
    guests: guests.rows.filter((g) => g.demo_id === d.id).map(toGuest),
  })));
}

export async function createDemo(input: { title: string; url: string; description: string | null; image: File | null }) {
  let imageKey: string | null = null;
  if (input.image && input.image.size > 0) {
    const ext = IMAGE_TYPES[input.image.type];
    if (!ext) throw new DemoError("The image must be a PNG, JPG, WebP, GIF or AVIF.", 400);
    if (input.image.size > MAX_IMAGE_BYTES) throw new DemoError("The image must be 5 MB or smaller.", 400);
    if (!storageConfigured()) throw new DemoError("Object storage is not configured (AWS_* missing), so images can't be stored.", 503);
    imageKey = `demos/${randomUUID()}.${ext}`;
    await assets().upload(imageKey, new Uint8Array(await input.image.arrayBuffer()), { contentType: input.image.type, cacheControl: "private, max-age=3600" });
  }
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO demo (title, url, description, image_key) VALUES ($1, $2, $3, $4) RETURNING id`,
    [input.title, input.url, input.description, imageKey],
  );
  return Number(rows[0].id);
}

export async function deleteDemo(id: number) {
  const { rows } = await pool.query<{ image_key: string | null }>(`DELETE FROM demo WHERE id = $1 RETURNING image_key`, [id]);
  if (!rows[0]) throw new DemoError("Demo not found.", 404);
  if (rows[0].image_key && storageConfigured()) await assets().delete(rows[0].image_key).catch((err) => console.warn("[demos] image delete failed:", err));
}

function checkWindow(startsAt: unknown, endsAt: unknown) {
  const start = new Date(String(startsAt));
  const end = new Date(String(endsAt));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new DemoError("Pick a start and an end for the access window.", 400);
  if (end <= start) throw new DemoError("The access window must end after it starts.", 400);
  return { start, end };
}

/** Adds a guest with a random password, returned once so the admin can pass it on. */
export async function addGuest(demoId: number, input: { name: string; email: string; startsAt: unknown; endsAt: unknown }) {
  const { start, end } = checkWindow(input.startsAt, input.endsAt);
  const password = randomPassword();
  try {
    const { rows } = await pool.query<GuestRow>(
      `INSERT INTO demo_guest (demo_id, name, email, password_hash, starts_at, ends_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [demoId, input.name, input.email, await hashPassword(password), start, end],
    );
    return { guest: toGuest(rows[0]), password };
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "23505") throw new DemoError("That email is already a guest on this demo.", 409);
    if (code === "23503") throw new DemoError("Demo not found.", 404);
    throw err;
  }
}

/** Changes a guest's access window and/or gives them a new random password. */
export async function updateGuest(id: number, input: { startsAt?: unknown; endsAt?: unknown; resetPassword?: boolean }) {
  const sets: string[] = [];
  const params: unknown[] = [];
  if (input.startsAt !== undefined || input.endsAt !== undefined) {
    const { start, end } = checkWindow(input.startsAt, input.endsAt);
    params.push(start, end);
    sets.push(`starts_at = $1`, `ends_at = $2`);
  }
  let password: string | undefined;
  if (input.resetPassword) {
    password = randomPassword();
    params.push(await hashPassword(password));
    sets.push(`password_hash = $${params.length}`);
  }
  if (!sets.length) throw new DemoError("Nothing to change.", 400);
  params.push(id);
  const { rows } = await pool.query<GuestRow>(`UPDATE demo_guest SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`, params);
  if (!rows[0]) throw new DemoError("Guest not found.", 404);
  return { guest: toGuest(rows[0]), password };
}

export async function removeGuest(id: number) {
  const { rowCount } = await pool.query(`DELETE FROM demo_guest WHERE id = $1`, [id]);
  if (!rowCount) throw new DemoError("Guest not found.", 404);
}

export type AccessResult =
  | { ok: true; demos: GuestDemo[] }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "not-yet"; startsAt: string }
  | { ok: false; reason: "expired" };

/** Checks a guest's email + password; returns the demos whose access window is open right now. */
export async function guestAccess(email: string, password: string): Promise<AccessResult> {
  const { rows } = await pool.query<GuestRow & { title: string; url: string; description: string | null; image_key: string | null }>(
    `SELECT g.*, d.title, d.url, d.description, d.image_key FROM demo_guest g JOIN demo d ON d.id = g.demo_id WHERE lower(g.email) = lower($1)`,
    [email],
  );
  const matches = [];
  for (const r of rows) if (await verifyPassword(password, r.password_hash)) matches.push(r);
  if (!matches.length) {
    // spend about the same time when the email is unknown, so timing doesn't reveal which emails are guests
    if (!rows.length) await verifyPassword(password, "00:00");
    return { ok: false, reason: "invalid" };
  }
  const now = Date.now();
  const open = matches.filter((r) => r.starts_at.getTime() <= now && now < r.ends_at.getTime());
  if (!open.length) {
    const upcoming = matches.filter((r) => r.starts_at.getTime() > now).sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime());
    return upcoming[0] ? { ok: false, reason: "not-yet", startsAt: upcoming[0].starts_at.toISOString() } : { ok: false, reason: "expired" };
  }
  return {
    ok: true,
    demos: await Promise.all(open.map(async (r) => ({
      title: r.title, url: r.url, description: r.description, imageUrl: await imageUrl(r.image_key), endsAt: r.ends_at.toISOString(),
    }))),
  };
}
