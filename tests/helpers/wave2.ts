/**
 * Shared set-up for the Wave 2 tests: the full schema with demos, a signed-in user for real route handlers, and small
 * demo/guest/document builders. Only the session lookup and the few Prisma reads behind lib/permissions.ts (and the guest
 * sign-in) are replaced, each by the same question in SQL, so the routes' own authorisation code runs for real.
 */
import { installTestDatabase } from "./pglite-pool";
import type { AppUser } from "@/lib/permissions";

export type Db = Awaited<ReturnType<typeof installTestDatabase>>;
let signedIn: AppUser | null = null;
/** The person every route request below comes from; null = signed out. */
export const signInAs = (user: AppUser | null) => { signedIn = user; };

export async function installWave2(): Promise<Db> {
  const db = await installTestDatabase();
  const { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } = await import("@/lib/demos-schema");
  await db.db.exec(DEMOS_SCHEMA); await db.db.exec(PROJECT_DEMO_SCHEMA);
  const one = async (sql: string, params: unknown[]) => (await db.pool.query(sql, params)).rows[0] ?? null;
  type Where = { where: Record<string, unknown> };
  Object.assign((globalThis as unknown as { __gpPrisma: object }).__gpPrisma, {
    app_user_role: { findFirst: ({ where }: Where) => one(`SELECT role FROM app_user_role WHERE user_id=$1 AND disabled_at IS NULL`, [where.user_id]) },
    project: { findUnique: ({ where }: Where) => one(`SELECT archived FROM project WHERE id=$1`, [String(where.id)]) },
    project_member: {
      findUnique: async ({ where }: Where) => {
        const key = where.project_id_user_id as { project_id: bigint; user_id: string };
        const r = await one(`SELECT m.can_edit,m.can_view_finance,p.archived FROM project_member m JOIN project p ON p.id=m.project_id WHERE m.project_id=$1 AND m.user_id=$2`, [String(key.project_id), key.user_id]);
        return r && { can_edit: r.can_edit, can_view_finance: r.can_view_finance, project: { archived: r.archived } };
      },
    },
    demo_guest: {
      findMany: async ({ where }: Where) => (await db.pool.query(`SELECT g.*,d.title,d.url,d.description,d.image_key FROM demo_guest g JOIN demo d ON d.id=g.demo_id WHERE lower(g.email)=lower($1)`, [(where.email as { equals: string }).equals]))
        .rows.map((r) => ({ ...r, demo: { title: r.title, url: r.url, description: r.description, image_key: r.image_key } })),
    },
  });
  const { auth } = await import("@/lib/auth");
  (auth.api as unknown as { getSession: unknown }).getSession = async () => (signedIn ? { user: signedIn, session: {} } : null);
  return db;
}

/** A same-origin browser request (pass `origin` to fake a cross-site one). */
export function request(method = "GET", body?: unknown, origin = "http://localhost:3000") {
  return new Request("http://localhost:3000/api/admin/test", { method, headers: { host: "localhost:3000", origin, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
export const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

export const status = (e: unknown) => (e as { status?: number }).status;
export const is = (code: number) => (e: unknown) => status(e) === code;

export async function addDemo(db: Db, title: string, owner: string | null, extra: { url?: string; description?: string | null; folder?: number | null } = {}) {
  const { rows } = await db.pool.query(`INSERT INTO demo(title,url,description,image_key,owner_id,folder_id) VALUES($1,$2,$3,'demos/cover.webp',$4,$5) RETURNING id`,
    [title, extra.url ?? "https://demo.example.com/", extra.description ?? "As shown", owner, extra.folder ?? null]);
  return String(rows[0].id);
}
export async function addGuest(db: Db, demo: string, email: string, password = "guest-password-1") {
  const { hashPassword } = await import("@/lib/passwords");
  await db.pool.query(`INSERT INTO demo_guest(demo_id,name,email,password_hash,starts_at,ends_at) VALUES($1,'Gina Guest',$2,$3,now()-interval '1 day',now()+interval '30 days')`, [demo, email, await hashPassword(password)]);
}
export async function addDocument(db: Db, project: string, name: string, by: string | null = null) {
  const { rows } = await db.pool.query(`INSERT INTO project_document(project_id,uploaded_by,original_name,content_type,byte_size,object_key) VALUES($1,$2,$3,'application/pdf',10,$4) RETURNING id`, [project, by, name, `k/${project}/${name}`]);
  return String(rows[0].id);
}
export const n = async (db: Db, sql: string, params: unknown[] = []) => Number(Object.values((await db.pool.query(sql, params)).rows[0])[0]);
