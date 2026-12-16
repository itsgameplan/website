import { randomUUID } from "node:crypto";
import { pool, prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { hostingOf, HOSTING_CLOSED } from "@/lib/hosting/read";
import type { HostingView } from "@/lib/hosting/view";
import { wakeDemo } from "@/lib/hosting/wake";
import { hashPassword, randomPassword, verifyPassword } from "@/lib/passwords";
import { assets, storageConfigured } from "@/lib/storage";

/**
 * Demos (a link + an optional cover image) and the guests allowed to open them.
 * Each guest has their own email + password and their own access window (starts_at → ends_at).
 * Guests of a whole folder of demos are in lib/demo-folder-guests.ts; both sign in through guestAccess below.
 * Cover images live in the private `assets` bucket under demos/…, shown through short-lived presigned links.
 */

export type DemoGuest = { id: number; demoId: number; name: string; email: string; startsAt: string; endsAt: string; createdAt: string };
export type Demo = { id: number; title: string; url: string; description: string | null; imageUrl: string | null; createdAt: string; folderId: number | null; guests: DemoGuest[]; projects: DemoProject[];
  /** set when it was deployed from GitHub; its url is empty until it is online */ hosting: HostingView | null;
  archivedAt: string | null;
  /** the salesperson who looks after it */ owner: { id: string; name: string } | null;
  /** the project made from it once the deal was won */ converted: { projectId: number; title: string; archived: boolean; at: string; canOpen: boolean } | null };
/** a project that shows this demo: linked itself, or through its (live) folder */
export type DemoProject = { id: number; title: string; via: "demo" | "folder" };
/** what a guest sees after signing in */
export type GuestDemo = { title: string; url: string; description: string | null; imageUrl: string | null; endsAt: string };

export { DEMOS_SCHEMA } from "@/lib/demos-schema";

export class DemoError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_LINK_SECONDS = 60 * 60;

/** A short-lived link to a stored cover image (null without one, or without storage). */
export const demoImageUrl = async (key: string | null) => {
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

/** The link without a user name and password in it, for copies that a whole project team sees. */
export function withoutLogin(link: string) {
  if (!link) return link; // a deployed demo that is not online has no link
  const url = new URL(link);
  url.username = ""; url.password = "";
  return url.toString();
}

type GuestRow = { id: bigint; demo_id: bigint; name: string; email: string; starts_at: Date; ends_at: Date; created_at: Date };
const toGuest = (g: GuestRow): DemoGuest => ({
  id: Number(g.id), demoId: Number(g.demo_id), name: g.name, email: g.email,
  startsAt: g.starts_at.toISOString(), endsAt: g.ends_at.toISOString(), createdAt: g.created_at.toISOString(),
});

/** Prisma's "record not found" / unique / foreign-key codes, turned into the panel's messages. */
const prismaCode = (err: unknown) => (err instanceof Prisma.PrismaClientKnownRequestError ? err.code : undefined);

/** Every demo, or with `ownerId` only the demos that person looks after and the projects they are on. */
export async function listDemos(ownerId: string | null = null): Promise<Demo[]> {
  const onTeam = ownerId ? { project_member: { some: { user_id: ownerId } } } : {};
  const [demos, links] = await Promise.all([
    prisma.demo.findMany({
      where: ownerId ? { owner_id: ownerId } : {},
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      include: { demo_guest: { orderBy: [{ starts_at: "asc" }, { id: "asc" }], omit: { password_hash: true } }, owner: { select: { id: true, name: true } },
        project_conversion: { select: { converted_at: true, project: { select: { id: true, title: true, archived: true, project_member: { where: { user_id: ownerId ?? "" }, select: { user_id: true } } } } } } },
    }),
    prisma.project_demo_link.findMany({ where: { project: { archived: false, ...onTeam } }, orderBy: { project: { title: "asc" } }, select: { demo_id: true, folder_id: true, project: { select: { id: true, title: true } } } }),
  ]);
  const projectsOf = (demoId: bigint, folderId: bigint | null) => {
    const found = new Map<number, DemoProject>();
    for (const l of links) {
      const via = l.demo_id === demoId ? "demo" as const : folderId != null && l.folder_id === folderId ? "folder" as const : null;
      const id = Number(l.project.id);
      if (via && found.get(id)?.via !== "demo") found.set(id, { id, title: l.project.title, via });
    }
    return [...found.values()];
  };
  const hosting = await hostingOf(demos.map((d) => d.id));
  return Promise.all(demos.map(async (d) => ({
    hosting: hosting.get(Number(d.id)) ?? null, archivedAt: d.archived_at?.toISOString() ?? null,
    id: Number(d.id), title: d.title, url: d.url, description: d.description, createdAt: d.created_at.toISOString(), folderId: d.folder_id == null ? null : Number(d.folder_id),
    imageUrl: await demoImageUrl(d.image_key),
    guests: d.demo_guest.map(toGuest),
    projects: projectsOf(d.id, d.folder_id), owner: d.owner,
    converted: d.project_conversion && {
      projectId: Number(d.project_conversion.project.id), title: d.project_conversion.project.title, archived: d.project_conversion.project.archived,
      at: d.project_conversion.converted_at.toISOString(), canOpen: !d.project_conversion.project.archived && (!ownerId || d.project_conversion.project.project_member.length > 0),
    },
  })));
}

/** The salesperson (or admin) a demo is given to; "" or null = owners and admins only. */
export async function demoOwner(value: unknown) {
  if (value == null || value === "") return null;
  const found = typeof value === "string" && value.length <= 255 && await prisma.app_user_role.findFirst({ where: { user_id: value, disabled_at: null, role: { in: ["OWNER", "ADMIN", "SALES"] } }, select: { user_id: true } });
  if (!found) throw new DemoError("Choose someone in sales, or an admin.", 400);
  return found.user_id;
}

/** Checks a cover image without storing it: its key's extension, or null when no file was sent. */
export function imageExtension(image: File | null | undefined) {
  if (!image || image.size === 0) return null;
  const ext = IMAGE_TYPES[image.type];
  if (!ext) throw new DemoError("The image must be a PNG, JPG, WebP, GIF or AVIF.", 400);
  if (image.size > MAX_IMAGE_BYTES) throw new DemoError("The image must be 5 MB or smaller.", 400);
  return ext;
}

/** Stores a cover image in the private bucket and returns its key (null when no file was sent). */
export async function storeImage(image: File | null | undefined) {
  const ext = imageExtension(image);
  if (!ext || !image) return null;
  if (!storageConfigured()) throw new DemoError("Object storage is not configured (AWS_* missing), so images can't be stored.", 503);
  const key = `demos/${randomUUID()}.${ext}`;
  await assets().upload(key, new Uint8Array(await image.arrayBuffer()), { contentType: image.type, cacheControl: "private, max-age=3600" });
  return key;
}
export const dropImage = async (key: string | null) => {
  // the cover a client accepted stays with the project's record, even after the demo gets a new one
  if (key && (await prisma.project_conversion.count({ where: { accepted_image_key: key } }))) return;
  if (key && storageConfigured()) return assets().delete(key).catch((err) => console.warn("[demos] image delete failed:", err));
};

export async function createDemo(input: { title: string; url: string; description: string | null; image: File | null; folderId?: string | null; ownerId?: string | null }) {
  const imageKey = await storeImage(input.image);
  const demo = await prisma.demo.create({
    data: { title: input.title, url: input.url, description: input.description, image_key: imageKey, folder_id: input.folderId ? BigInt(input.folderId) : null, owner_id: input.ownerId ?? null },
    select: { id: true },
  }).catch(async (err) => {
    await dropImage(imageKey); // no row points at it
    if (prismaCode(err) === "P2003") throw new DemoError("Folder not found.", 404);
    throw err;
  });
  return Number(demo.id);
}

/**
 * Changes a demo's details. Only the fields that are passed change. A new image replaces the cover (the old file
 * is deleted once the row points at the new one); removeImage clears it. Guests and their access are untouched.
 */
export async function updateDemo(id: number, input: { title?: string; url?: string; description?: string | null; image?: File | null; removeImage?: boolean; folderId?: string | null; ownerId?: string | null }) {
  const current = await prisma.demo.findUnique({ where: { id: BigInt(id) }, select: { image_key: true, folder_id: true } });
  if (!current) throw new DemoError("Demo not found.", 404);
  const data: Prisma.demoUncheckedUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.url !== undefined) data.url = input.url;
  if (input.description !== undefined) data.description = input.description;
  if (input.folderId !== undefined) data.folder_id = input.folderId ? BigInt(input.folderId) : null;
  if (input.ownerId !== undefined) data.owner_id = input.ownerId;
  const newKey = await storeImage(input.image);
  if (newKey) data.image_key = newKey;
  else if (input.removeImage) data.image_key = null;
  if (!Object.keys(data).length) throw new DemoError("Nothing to change.", 400);
  try {
    await prisma.demo.update({ where: { id: BigInt(id) }, data, select: { id: true } });
  } catch (err) {
    await dropImage(newKey); // the row never pointed at it
    if (prismaCode(err) === "P2025") throw new DemoError("Demo not found.", 404);
    if (prismaCode(err) === "P2003") throw new DemoError("Folder not found.", 404);
    throw err;
  }
  // the owner, and the guests of its folder, may open a private demo
  if ("owner_id" in data || (data.folder_id !== undefined && data.folder_id !== current.folder_id)) await wakeDemo(id);
  if ("image_key" in data && current.image_key && current.image_key !== data.image_key) await dropImage(current.image_key);
}

/** Removes our record. A demo with hosting keeps it until Cloudflare confirmed the clean-up, so nothing is left behind unseen. */
export async function deleteDemo(id: number) {
  const hosting = (await pool.query<{ state: string }>(`SELECT h.state FROM demo_hosting h WHERE h.demo_id=$1 AND NOT EXISTS (SELECT 1 FROM project_conversion c WHERE c.demo_id=$1)`, [id])).rows[0];
  if (hosting && hosting.state !== "DELETED") throw new DemoError(hosting.state === "DELETING" ? "The hosting is still being deleted. Try again when that is done." : "Delete the hosting of this demo first.", 409);
  if (hosting) await pool.query(`DELETE FROM demo_hosting WHERE demo_id=$1 AND state='DELETED'`, [id]);
  const removed = await prisma.demo.delete({ where: { id: BigInt(id) }, select: { image_key: true } }).catch((err) => {
    if (prismaCode(err) === "P2025") throw new DemoError("Demo not found.", 404);
    // a won demo is part of its project's history (ON DELETE RESTRICT)
    if (prismaCode(err) === "P2003") throw new DemoError("This demo was converted into a project, so it can't be deleted. Remove its guests to close access.", 409);
    throw err;
  });
  await dropImage(removed.image_key);
}

export function checkWindow(startsAt: unknown, endsAt: unknown) {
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
    await wakeDemo(demoId);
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
  if (data.starts_at) await wakeDemo(String(guest.demo_id));
  return { guest: toGuest(guest), password };
}

export async function removeGuest(id: number) {
  const { rows } = await pool.query<{ demo_id: string }>(`DELETE FROM demo_guest WHERE id=$1 RETURNING demo_id`, [id]);
  if (!rows[0]) throw new DemoError("Guest not found.", 404);
  await wakeDemo(rows[0].demo_id);
}

/** A guest login that was just checked, for opening a portal session (lib/client-portal.ts). */
export type GuestLogin = { guestId: string | null; folderGuestId: string | null; passwordHash: string };
export type AccessResult =
  | { ok: true; demos: GuestDemo[]; logins: GuestLogin[] }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "not-yet"; startsAt: string }
  | { ok: false; reason: "expired" };

/** One login that matched: its window, and the demos it is for (all of those in the folder, for a folder's guest). */
type Login = GuestLogin & { starts_at: Date; ends_at: Date; demos: { id: string; title: string; url: string; description: string | null; image_key: string | null }[] };

/** Checks the email + password of a demo's or a folder's guest; returns the demos they may open right now. */
export async function guestAccess(email: string, password: string): Promise<AccessResult> {
  const [single, folder] = await Promise.all([
    prisma.demo_guest.findMany({
      where: { email: { equals: email, mode: "insensitive" } },
      include: { demo: { select: { title: true, url: true, description: true, image_key: true } } },
    }),
    pool.query<Omit<Login, keyof GuestLogin> & { id: string; password_hash: string }>(`SELECT g.id, g.password_hash, g.starts_at, g.ends_at,
        COALESCE((SELECT json_agg(json_build_object('id',d.id::text,'title',d.title,'url',d.url,'description',d.description,'image_key',d.image_key) ORDER BY lower(d.title),d.id) FROM demo d WHERE d.folder_id=g.folder_id),'[]'::json) AS demos
      FROM demo_folder_guest g WHERE lower(g.email)=lower($1) ORDER BY g.id`, [email]),
  ]);
  const rows: Login[] = [
    ...single.map(({ demo, ...g }) => ({ guestId: String(g.id), folderGuestId: null, passwordHash: g.password_hash, starts_at: g.starts_at, ends_at: g.ends_at, demos: [{ id: String(g.demo_id), ...demo }] })),
    ...folder.rows.map(({ id, password_hash, ...g }) => ({ guestId: null, folderGuestId: String(id), passwordHash: password_hash, ...g })),
  ];
  const matches: Login[] = [];
  for (const r of rows) if (await verifyPassword(password, r.passwordHash)) matches.push(r);
  if (!matches.length) {
    // spend about the same time when the email is unknown, so timing doesn't reveal which emails are guests
    if (!rows.length) await verifyPassword(password, "00:00");
    return { ok: false, reason: "invalid" };
  }
  const now = Date.now();
  // an archived demo, or a deployed one that is offline, opens for nobody
  const closed = new Set((await pool.query<{ id: string }>(`SELECT d.id FROM demo d WHERE d.id IN (SELECT value::bigint FROM jsonb_array_elements_text($1::jsonb)) AND (d.archived_at IS NOT NULL OR ${HOSTING_CLOSED})`, [JSON.stringify(matches.flatMap((r) => r.demos.map((d) => d.id)))])).rows.map((r) => String(r.id)));
  const open = matches.filter((r) => r.starts_at.getTime() <= now && now < r.ends_at.getTime())
    .flatMap((r) => r.demos.filter((d) => !closed.has(d.id)).map((demo) => ({ demo, ends_at: r.ends_at })));
  if (!open.length) {
    const upcoming = matches.filter((r) => r.starts_at.getTime() > now).sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime());
    return upcoming[0] ? { ok: false, reason: "not-yet", startsAt: upcoming[0].starts_at.toISOString() } : { ok: false, reason: "expired" };
  }
  return {
    ok: true,
    logins: matches.filter((r) => r.starts_at.getTime() <= now && now < r.ends_at.getTime()).map(({ guestId, folderGuestId, passwordHash }) => ({ guestId, folderGuestId, passwordHash })),
    demos: await Promise.all(open.map(async (r) => ({
      title: r.demo.title, url: r.demo.url, description: r.demo.description, imageUrl: await demoImageUrl(r.demo.image_key), endsAt: r.ends_at.toISOString(),
    }))),
  };
}
