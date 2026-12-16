import { pool } from "@/lib/db";
import { MESSAGE_KINDS, type FormMessage, type MessageKind } from "@/lib/messages";

/**
 * Inbox / Replied for website form messages. A message is "replied" once a reply was sent from GamePlan
 * (automatic) or an admin moved it there by hand; moving it back to the inbox removes the mark.
 * Kept in its own table so the form_message rows written by the public forms never change.
 */
export const MESSAGE_STATUS_SCHEMA = `
CREATE TABLE IF NOT EXISTS form_message_status (
  form_message_id BIGINT PRIMARY KEY,
  replied_how TEXT NOT NULL CHECK (replied_how IN ('SENT','MANUAL')),
  replied_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  replied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS form_message_status_at_idx ON form_message_status(replied_at DESC);
`;

export type Box = "inbox" | "replied";
export const BOXES: Box[] = ["inbox", "replied"];
export type Replied = { how: "SENT" | "MANUAL"; by: string | null; at: string };
export type InboxMessage = FormMessage & { replied: Replied | null; /** projects this message was filed under */ projects: { id: string; title: string }[] };

type Row = {
  id: string; kind: string; name: string; email: string; company: string | null; phone: string | null; answers: unknown; notes: string | null;
  message: string; locale: string; page: string | null; created_at: Date; replied_how: "SENT" | "MANUAL" | null; replied_at: Date | null; replied_by_name: string | null; projects: { id: string; title: string }[] | null;
};

const toInboxMessage = (r: Row): InboxMessage => ({
  id: Number(r.id), kind: r.kind as MessageKind, name: r.name, email: r.email, company: r.company, phone: r.phone,
  answers: (r.answers ?? {}) as Record<string, string>, notes: r.notes, message: r.message, locale: r.locale === "ar" ? "ar" : "en", page: r.page,
  createdAt: r.created_at.toISOString(),
  projects: (r.projects ?? []).map((p) => ({ id: String(p.id), title: p.title })),
  replied: r.replied_how ? { how: r.replied_how, by: r.replied_by_name, at: (r.replied_at as Date).toISOString() } : null,
});

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** One page of a box, newest first, with per-form counts for that box and the size of each box. */
export async function listInbox({ kind, search, page = 1, pageSize = 25, box = "inbox" }: { kind?: MessageKind; search?: string; page?: number; pageSize?: number; box?: Box }) {
  const size = Math.min(100, Math.max(1, Math.floor(pageSize)));
  const pageNo = Math.max(1, Math.floor(page));
  const q = search?.trim();
  const inBox = box === "replied" ? "s.form_message_id IS NOT NULL" : "s.form_message_id IS NULL";
  const params: unknown[] = [];
  const filters = [inBox];
  if (kind) { params.push(kind); filters.push(`m.kind = $${params.length}`); }
  if (q) { params.push(like(q)); const p = `$${params.length}`; filters.push(`(m.name ILIKE ${p} OR m.email ILIKE ${p} OR coalesce(m.company,'') ILIKE ${p} OR m.message ILIKE ${p})`); }
  const where = filters.join(" AND ");
  const order = box === "replied" ? "s.replied_at DESC, m.id DESC" : "m.created_at DESC, m.id DESC";
  const from = `FROM form_message m LEFT JOIN form_message_status s ON s.form_message_id = m.id`;
  const [list, total, kinds, boxes] = await Promise.all([
    pool.query<Row>(`SELECT m.*, s.replied_how, s.replied_at, u.name AS replied_by_name,
        (SELECT json_agg(json_build_object('id', p.id, 'title', p.title) ORDER BY p.title) FROM communication_event e JOIN project p ON p.id=e.project_id WHERE e.form_message_id=m.id) AS projects ${from} LEFT JOIN "user" u ON u.id = s.replied_by
      WHERE ${where} ORDER BY ${order} LIMIT ${size} OFFSET ${(pageNo - 1) * size}`, params),
    pool.query<{ n: number }>(`SELECT count(*)::int AS n ${from} WHERE ${where}`, params),
    pool.query<{ kind: string; n: number }>(`SELECT m.kind, count(*)::int AS n ${from} WHERE ${inBox} GROUP BY m.kind`),
    pool.query<{ replied: number; total: number }>(`SELECT count(s.form_message_id)::int AS replied, count(*)::int AS total ${from}`),
  ]);
  const byKind = Object.fromEntries(MESSAGE_KINDS.map((k) => [k, 0])) as Record<MessageKind, number>;
  for (const r of kinds.rows) if (r.kind in byKind) byKind[r.kind as MessageKind] = r.n;
  const b = boxes.rows[0] ?? { replied: 0, total: 0 };
  return {
    messages: list.rows.map(toInboxMessage), total: total.rows[0]?.n ?? 0, page: pageNo, pageSize: size, byKind, box,
    boxes: { inbox: b.total - b.replied, replied: b.replied } as Record<Box, number>,
  };
}
export type InboxData = Awaited<ReturnType<typeof listInbox>>;

export class MessageNotFoundError extends Error { status = 404 as const; constructor() { super("Message not found."); } }

/** The parts of one message needed to file it under a project. */
export async function markableMessage(id: number) {
  const { rows } = await pool.query<{ email: string; message: string; created_at: Date }>(`SELECT email, message, created_at FROM form_message WHERE id=$1`, [id]);
  if (!rows[0]) throw new MessageNotFoundError();
  return { id, email: rows[0].email, message: rows[0].message, createdAt: rows[0].created_at.toISOString() };
}

async function requireMessage(id: number) {
  const { rowCount } = await pool.query(`SELECT 1 FROM form_message WHERE id=$1`, [id]);
  if (!rowCount) throw new MessageNotFoundError();
}

/** Moves a message to Replied. A reply sent from GamePlan always records itself (and replaces a manual mark). */
export async function markReplied(id: number, userId: string, how: "SENT" | "MANUAL") {
  await requireMessage(id);
  await pool.query(
    `INSERT INTO form_message_status(form_message_id, replied_how, replied_by) VALUES($1,$2,$3)
     ON CONFLICT (form_message_id) DO UPDATE SET replied_how=EXCLUDED.replied_how, replied_by=EXCLUDED.replied_by, replied_at=now()
     WHERE $2 = 'SENT' OR form_message_status.replied_how = 'MANUAL'`, [id, how, userId]);
}

/** Moves a message back to the inbox (keeps its reply history). */
export async function markInbox(id: number) {
  await requireMessage(id);
  await pool.query(`DELETE FROM form_message_status WHERE form_message_id=$1`, [id]);
}
