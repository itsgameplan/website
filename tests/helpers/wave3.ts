/**
 * Set-up for the Wave 3 tests (demos deployed from GitHub): the Wave 2 set-up, real Prisma on the same in-process
 * database, the fake GitHub and Cloudflare, and short ways to do what a person or the worker does. Everything goes through
 * the real route handlers, services and worker.
 */
import { strict as assert } from "node:assert";
import { createHmac, randomUUID } from "node:crypto";
import { afterEach } from "node:test";
import { NextRequest } from "next/server";
import { Pool, types } from "pg";
import { addUser } from "./seed";
import { ENV, fakeProviders, type Build, type Fake, type Repo } from "./fake-providers";
import { ctx, installWave2, n, signInAs, type Db } from "./wave2";
import type { AppUser } from "@/lib/permissions";

export type Row = Record<string, unknown>;
export const ORIGIN = "http://localhost:3000";
export const STATIC = { "index.html": "<h1>Hi</h1>" };
export const pkg = (p: object) => JSON.stringify({ name: "x", ...p });
export const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
export const from = (ms: number) => new Date(Date.now() + ms);

/** Prisma's own pg adapter talking to PGlite, so lib/demos.ts runs as it is. */
async function realPrisma(db: Db) {
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const { PrismaClient } = await import("@/lib/generated/prisma/client");
  type Query = { text: string; values: unknown[]; types: { getTypeParser: (oid: number, format: string) => (v: string) => unknown } };
  await db.db.exec("SET TIME ZONE 'UTC'"); // as on the server: the adapter reads times as UTC
  const query = async (q: Query) => {
    const parsers = Object.fromEntries(Object.values(types.builtins).map((oid) => [oid, q.types.getTypeParser(Number(oid), "text")]));
    const r = await db.db.query(q.text, q.values, { rowMode: "array", parsers });
    return { rows: r.rows, fields: r.fields, rowCount: r.rows.length || r.affectedRows || 0 };
  };
  class PglitePool extends Pool {
    query = query as never;
    connect = (async () => { const c = await db.pool.connect(); return { query, release: c.release, on() {}, removeListener() {} }; }) as never;
  }
  return new PrismaClient({ adapter: new PrismaPg(new PglitePool()) });
}

let current: Fake | null = null;
// registered while the test file loads: inside before() it would not run
afterEach(() => { current?.healthy(); assert.deepEqual(current?.unknown.splice(0) ?? [], [], "requests to addresses the fake does not know"); });

export type World = Awaited<ReturnType<typeof installWave3>>;
/** The office: people, and (unless `connect` is false) a connected GitHub account and a checked Cloudflare. */
export async function installWave3(opts: { connect?: boolean } = {}) {
  Object.assign(process.env, ENV);
  const db = await installWave2();
  const prisma = await realPrisma(db), target = (globalThis as unknown as { __gpPrisma: Record<string, unknown> }).__gpPrisma;
  for (const model of ["demo", "demo_guest", "project_demo_link", "project_conversion", "app_user_role"] as const) target[model] = prisma[model];
  const fake: Fake = current = fakeProviders();
  globalThis.fetch = fake.fetch;

  const who = {} as Record<"owner" | "boss" | "sally" | "sam" | "pm" | "fin" | "dev", AppUser>;
  for (const [id, role] of [["owner", "OWNER"], ["boss", "ADMIN"], ["sally", "SALES"], ["sam", "SALES"], ["pm", "PROJECT_MANAGER"], ["fin", "FINANCE"], ["dev", "MEMBER"]] as const) who[id] = await addUser(db.pool, id, role);
  const routes = {
    demos: await import("@/app/api/admin/demos/route"), demo: await import("@/app/api/admin/demos/[id]/route"), hosting: await import("@/app/api/admin/demos/[id]/hosting/route"), archive: await import("@/app/api/admin/demos/[id]/archive/route"),
    convert: await import("@/app/api/admin/demos/[id]/convert/route"), guests: await import("@/app/api/admin/demos/[id]/guests/route"), guest: await import("@/app/api/admin/guests/[id]/route"),
    status: await import("@/app/api/admin/demo-hosting/route"), repositories: await import("@/app/api/admin/demo-hosting/repositories/route"), settings: await import("@/app/api/admin/integrations/hosting/route"), webhook: await import("@/app/api/integrations/github/webhook/route"),
  };
  const { runDueHosting } = await import("@/lib/hosting/reconcile");
  const repositories = await import("@/lib/hosting/repositories");
  const rows = async <T = Row>(sql: string, params: unknown[] = []) => (await db.pool.query(sql, params)).rows as T[];

  /** A browser request; an object is sent as JSON, a FormData as a form. */
  const req = (path: string, method = "GET", body?: unknown, origin = ORIGIN) => new NextRequest(`${ORIGIN}${path}`, {
    method, headers: { host: "localhost:3000", origin, ...(body instanceof FormData ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
  });
  const answer = async (res: Response | Promise<Response>) => { const r = await res; return { status: r.status, body: await r.json() }; };
  const form = (fields: Row) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.set(k, String(v)); return f; };

  const settings = (body?: unknown, user: AppUser = who.boss) => { signInAs(user); return answer(body ? routes.settings.POST(req("/s", "POST", body)) : routes.settings.GET(req("/s"))); };
  const account = fake.addInstallation("itsorg");
  /** A repository in the connected account, approved for demos unless told otherwise. */
  async function repo(name: string, files?: Record<string, string>, extra: Parameters<Fake["addRepo"]>[3] & { approve?: boolean } = {}) {
    const { approve = true, ...rest } = extra, made = fake.addRepo(account, name, files, rest);
    await repositories.syncRepositories();
    if (approve) await repositories.allowRepository(made.id, true);
    return made;
  }
  const inspect = (user: AppUser, query: Record<string, string>) => { signInAs(user); return answer(routes.repositories.GET(req(`/r?${new URLSearchParams(query)}`))); };
  /** The New demo form, posted as `user`. */
  const post = (user: AppUser, fields: Row) => { signInAs(user); return answer(routes.demos.POST(req("/d", "POST", form({ source: "github", title: "Demo", requestKey: randomUUID(), ...fields })))); };
  const act = (id: string, action: string, user: AppUser = who.boss, confirm?: string) => { signInAs(user); return answer(routes.hosting.POST(req("/h", "POST", { action, confirm }), ctx({ id }))); };
  const configure = async (id: string, change: Row, user: AppUser = who.boss) => {
    const h = await hosting(id);
    signInAs(user);
    return answer(routes.hosting.PATCH(req("/h", "PATCH", { branch: h.branch, rootDir: h.root_dir, buildCommand: h.build_command, outputDir: h.output_dir, visibility: h.visibility, ...change }), ctx({ id })));
  };
  const archive = (id: string, archived: boolean, user: AppUser = who.boss) => { signInAs(user); return answer(routes.archive.POST(req("/a", "POST", { archived }), ctx({ id }))); };
  const remove = (id: string, user: AppUser = who.boss) => { signInAs(user); return answer(routes.demo.DELETE(req("/d", "DELETE"), ctx({ id }))); };
  const convert = (id: string, user: AppUser, body: Row = {}) => { signInAs(user); return answer(routes.convert.POST(req("/c", "POST", { title: "Project", clientName: "Acme", ...body }), ctx({ id }))); };
  const guest = async (id: string, email: string, startsAt = from(-DAY), endsAt = from(30 * DAY)) => {
    signInAs(who.boss);
    const made = await answer(routes.guests.POST(req("/g", "POST", { name: "Gina", email, startsAt, endsAt }), ctx({ id })));
    assert.equal(made.status, 201);
    return { id: String(made.body.guest.id), password: String(made.body.password) };
  };

  const hosting = async (id: string) => (await rows(`SELECT * FROM demo_hosting WHERE demo_id=$1`, [id]))[0];
  const deployments = (id: string) => rows(`SELECT * FROM demo_deployment WHERE demo_id=$1 ORDER BY id`, [id]);
  const url = async (id: string) => (await rows<{ url: string }>(`SELECT url FROM demo WHERE id=$1`, [id]))[0].url;
  /** What the Demos page shows for it. */
  const view = async (id: string) => {
    const h = (await (await import("@/lib/hosting/read")).hostingOf([id])).get(Number(id))!, [d] = await rows(`SELECT archived_at FROM demo WHERE id=$1`, [id]);
    return { ...h, ...(await import("@/lib/hosting/view")).hostingStatus(h, Boolean(d.archived_at)) };
  };
  const notices = (kind: string, id: string) => rows<{ user_id: string; title: string }>(`SELECT user_id,title FROM project_notification WHERE kind=$1 AND href=$2 ORDER BY user_id,id`, [kind, `/admin/demos?demo=${id}`]);

  /** The worker handles what is due. With an id: that demo is due now, whatever it was waiting for. */
  async function work(id?: string) {
    if (id) await db.pool.query(`UPDATE demo_hosting SET due_at=now() WHERE demo_id=$1`, [id]);
    let turns = 0;
    while (await runDueHosting()) assert.ok(++turns < 30, "the worker goes round in circles");
    return turns;
  }
  /** How Cloudflare knows the demo's builds. */
  const builds = async (id: string): Promise<Build[]> => { const h = await hosting(id); return fake.of(String(h.kind === "WORKER" ? h.resource_id : h.resource_name)); };
  async function finish(id: string, outcome: Build["outcome"] = "success") { fake.finish((await builds(id)).at(-1)!, outcome); await work(id); }
  async function demo(repository: Repo, fields: Row = {}, user: AppUser = who.sally) {
    const made = await post(user, { repositoryId: repository.id, ...fields });
    assert.equal(made.status, 201, made.body.error);
    return String(made.body.id);
  }
  /** A demo that is online. */
  async function live(repository: Repo, fields: Row = {}, user: AppUser = who.sally) {
    const id = await demo(repository, fields, user);
    await work(); await finish(id);
    assert.equal((await view(id)).live?.status, "READY");
    return id;
  }
  async function deliver(event: string, payload: unknown, opts: { id?: string; secret?: string; signature?: string | null } = {}) {
    const raw = JSON.stringify(payload), signature = opts.signature === undefined ? `sha256=${createHmac("sha256", opts.secret ?? ENV.GITHUB_APP_WEBHOOK_SECRET).update(raw).digest("hex")}` : opts.signature;
    const headers = { "x-github-delivery": opts.id ?? randomUUID(), "x-github-event": event, ...(signature ? { "x-hub-signature-256": signature } : {}) };
    return (await routes.webhook.POST(new Request(`${ORIGIN}/w`, { method: "POST", headers, body: raw }))).status;
  }
  const pushEvent = (r: Repo, branch: string, after: string, at = Date.now()) => ({ ref: `refs/heads/${branch}`, after, installation: { id: account }, repository: { id: r.id, name: r.name, owner: r.owner, pushed_at: Math.floor(at / 1000) } });

  if (opts.connect !== false) {
    assert.equal((await settings({ action: "connect", account })).status, 200);
    assert.equal((await settings({ action: "check-cloudflare" })).body.cloudflare.check.ok, true);
  }
  signInAs(null);
  return { db, fake, who, routes, account, rows, req, answer, form, settings, repo, inspect, post, act, configure, archive, remove, convert, guest, hosting, deployments, url, view, notices, work, builds, finish, demo, live, deliver, pushEvent,
    count: (sql: string, params: unknown[] = []) => n(db, sql, params), close: async () => { await db.db.close(); } };
}
