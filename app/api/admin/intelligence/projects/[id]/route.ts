import { projectCommunications } from "@/lib/intelligence/mailbox";
import { AccessError, isId, requireProjectView } from "@/lib/intelligence/access";
import { enqueue } from "@/lib/intelligence/jobs";
import { pool } from "@/lib/db";
import { withUser } from "@/lib/intelligence/http";

type Ctx = { params: Promise<{ id: string }> };
const valid = (id: string) => { if (!isId(id)) throw new AccessError("Project not found.", 404); return id; };

/** Communications tab: shared threads, latest AI summaries (with time and sources), suggestion counts. */
export async function GET(req: Request, { params }: Ctx) { return withUser(req, "project", async (user) => projectCommunications(user, valid((await params).id), Number(new URL(req.url).searchParams.get("threads")) || 50)); }

/** POST: re-queue analysis of this project's shared threads (unchanged threads are skipped, so this is cheap). Editors only. */
export async function POST(req: Request, { params }: Ctx) {
  return withUser(req, "project", async (user) => {
    const id = valid((await params).id);
    if (!(await requireProjectView(user, id)).edit) throw new AccessError("Project edit access required.", 403);
    const { rows } = await pool.query<{ thread_id: string; connection_id: string; content_hash: string }>(
      `SELECT l.thread_id, t.connection_id, t.content_hash FROM project_email_link l JOIN email_thread t ON t.id=l.thread_id WHERE l.project_id=$1 AND l.status='CONFIRMED' AND l.shared`, [id]);
    for (const r of rows) await enqueue("ANALYZE_THREAD", { connectionId: String(r.connection_id), payload: { threadId: String(r.thread_id), projectId: id }, idempotencyKey: `analyze:${r.thread_id}:${id}:${r.content_hash}` });
    return { queued: rows.length };
  }, { write: true, status: 202 });
}
