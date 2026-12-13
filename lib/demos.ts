import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { hashPassword, randomPassword, verifyPassword } from "@/lib/passwords";
import { assets, storageConfigured } from "@/lib/storage";

/**
 * Demos (a link + an optional cover image) and the guests allowed to open them.
 * Each guest has their own email + password and their own access window (starts_at → ends_at).
 * Cover images live in the private `assets` bucket under demos/…, shown through short-lived presigned links.
 */

export type DemoGuest = { id: number; demoId: number; name: string; email: string; startsAt: string; endsAt: string; createdAt: string };
export type Demo = { id: number; title: string; url: string; description: string | null; imageUrl: string | null; createdAt: string; folderId: number | null; guests: DemoGuest[] };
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

type GuestRow = { id: bigint; demo_id: bigint; name: string; email: string; starts_at: Date; ends_at: Date; created_at: Date };
const toGuest = (g: GuestRow): DemoGuest => ({
  id: Number(g.id), demoId: Number(g.demo_id), name: g.name, email: g.email,
  startsAt: g.starts_at.toISOString(), endsAt: g.ends_at.toISOString(), createdAt: g.created_at.toISOString(),
});

/** Prisma's "record not found" / unique / foreign-key codes, turned into the panel's messages. */
const prismaCode = (err: unknown) => (err instanceof Prisma.PrismaClientKnownRequestError ? err.code : undefined);

export async function listDemos(): Promise<Demo[]> {
  const demos = await prisma.demo.findMany({
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    include: { demo_guest: { orderBy: [{ starts_at: "asc" }, { id: "asc" }], omit: { password_hash: true } } },
  });
  return Promise.all(demos.map(async (d) => ({
    id: Number(d.id), title: d.title, url: d.url, description: d.description, createdAt: d.created_at.toISOString(), folderId: d.folder_id == null ? null : Number(d.folder_id),
    imageUrl: await imageUrl(d.image_key),
    guests: d.demo_guest.map(toGuest),
  })));
}

export async function createDemo(input: { title: string; url: string; description: string | null; image: File | null; folderId?: string | null }) {
  let imageKey: string | null = null;
  if (input.image && input.image.size > 0) {
    const ext = IMAGE_TYPES[input.image.type];
    if (!ext) throw new DemoError("The image must be a PNG, JPG, WebP, GIF or AVIF.", 400);
    if (input.image.size > MAX_IMAGE_BYTES) throw new DemoError("The image must be 5 MB or smaller.", 400);
    if (!storageConfigured()) throw new DemoError("Object storage is not configured (AWS_* missing), so images can't be stored.", 503);
    imageKey = `demos/${randomUUID()}.${ext}`;
    await assets().upload(imageKey, new Uint8Array(await input.image.arrayBuffer()), { contentType: input.image.type, cacheControl: "private, max-age=3600" });
  }
  const demo = await prisma.demo.create({
    data: { title: input.title, url: input.url, description: input.description, image_key: imageKey, folder_id: input.folderId ? BigInt(input.folderId) : null },
    select: { id: true },
  });
  return Number(demo.id);
}

export async function deleteDemo(id: number) {
  const removed = await prisma.demo.delete({ where: { id: BigInt(id) }, select: { image_key: true } }).catch((err) => {
    if (prismaCode(err) === "P2025") throw new DemoError("Demo not found.", 404);
    throw err;
  });
  if (removed.image_key && storageConfigured()) await assets().delete(removed.image_key).catch((err) => console.warn("[demos] image delete failed:", err));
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
    const guest = await prisma.demo_guest.create({
      data: { demo_id: BigInt(demoId), name: input.name, email: input.email, password_hash: await hashPassword(password), starts_at: start, ends_at: end },
      omit: { password_hash: true },
    });
    return { guest: toGuest(guest), password };
  } catch (err) {
    const code = prismaCode(err);
    if (code === "P2002") throw new DemoError("That email is already a guest on this demo.", 409);
    if (code === "P2003") throw new DemoError("Demo not found.", 404);
    throw err;
  }
}

/** Changes a guest's access window and/or gives them a new random password. */
export async function updateGuest(id: number, input: { startsAt?: unknown; endsAt?: unknown; resetPassword?: boolean }) {
  const data: Prisma.demo_guestUpdateInput = {};
  if (input.startsAt !== undefined || input.endsAt !== undefined) {
    const { start, end } = checkWindow(input.startsAt, input.endsAt);
    data.starts_at = start;
    data.ends_at = end;
  }
  let password: string | undefined;
  if (input.resetPassword) {
    password = randomPassword();
    data.password_hash = await hashPassword(password);
  }
  if (!Object.keys(data).length) throw new DemoError("Nothing to change.", 400);
  const guest = await prisma.demo_guest.update({ where: { id: BigInt(id) }, data, omit: { password_hash: true } }).catch((err) => {
    if (prismaCode(err) === "P2025") throw new DemoError("Guest not found.", 404);
    throw err;
  });
  return { guest: toGuest(guest), password };
}

export async function removeGuest(id: number) {
  const { count } = await prisma.demo_guest.deleteMany({ where: { id: BigInt(id) } });
  if (!count) throw new DemoError("Guest not found.", 404);
}

export type AccessResult =
  | { ok: true; demos: GuestDemo[] }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "not-yet"; startsAt: string }
  | { ok: false; reason: "expired" };

/** Checks a guest's email + password; returns the demos whose access window is open right now. */
export async function guestAccess(email: string, password: string): Promise<AccessResult> {
  const rows = await prisma.demo_guest.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    include: { demo: { select: { title: true, url: true, description: true, image_key: true } } },
  });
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
      title: r.demo.title, url: r.demo.url, description: r.demo.description, imageUrl: await imageUrl(r.demo.image_key), endsAt: r.ends_at.toISOString(),
    }))),
  };
}
