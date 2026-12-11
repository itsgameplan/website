import { prisma } from "@/lib/db";

/** The forms on the site: Venture Program, Advisory and Contact (EN and AR). */
export const MESSAGE_KINDS = ["venture", "advisory", "contact"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export type FormMessage = {
  id: number;
  kind: MessageKind;
  name: string;
  email: string;
  company: string | null;
  phone: string | null;
  /** the visitor's picks, labelled in English: { "What's it about?": "Partnership" } */
  answers: Record<string, string>;
  notes: string | null;
  message: string;
  locale: "en" | "ar";
  page: string | null;
  createdAt: string;
};

export type NewMessage = Omit<FormMessage, "id" | "createdAt">;

/** Idempotent: safe to run on every `npm run db:setup`. */
export const MESSAGES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS form_message (
    id          BIGSERIAL PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('venture', 'advisory', 'contact')),
    name        TEXT NOT NULL,
    email       TEXT NOT NULL,
    company     TEXT,
    phone       TEXT,
    answers     JSONB NOT NULL DEFAULT '{}'::jsonb,
    notes       TEXT,
    message     TEXT NOT NULL,
    locale      TEXT NOT NULL DEFAULT 'en',
    page        TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS form_message_created_idx ON form_message (created_at DESC);
  CREATE INDEX IF NOT EXISTS form_message_kind_idx ON form_message (kind, created_at DESC);
`;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LIMITS = { name: 120, email: 254, company: 160, phone: 40, notes: 4000, message: 8000, page: 500, answerKey: 120, answerValue: 500, answers: 20 };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Checks and trims a submission from the public form. Returns the clean message or a list of problems. */
export function parseMessage(body: unknown): { ok: true; value: NewMessage } | { ok: false; errors: string[] } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const errors: string[] = [];
  const kind = b.kind as MessageKind;
  if (!MESSAGE_KINDS.includes(kind)) errors.push("kind must be one of " + MESSAGE_KINDS.join(", "));
  const name = str(b.name, LIMITS.name);
  if (!name) errors.push("name is required");
  const email = str(b.email, LIMITS.email);
  if (!EMAIL_RE.test(email)) errors.push("a valid email is required");
  const message = str(b.message, LIMITS.message);
  if (!message) errors.push("message is required");

  const answers: Record<string, string> = {};
  if (b.answers && typeof b.answers === "object" && !Array.isArray(b.answers)) {
    for (const [k, v] of Object.entries(b.answers as Record<string, unknown>).slice(0, LIMITS.answers)) {
      const key = k.trim().slice(0, LIMITS.answerKey);
      const value = str(v, LIMITS.answerValue);
      if (key && value) answers[key] = value;
    }
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      kind, name, email, message, answers,
      company: str(b.company, LIMITS.company) || null,
      phone: str(b.phone, LIMITS.phone) || null,
      notes: str(b.notes, LIMITS.notes) || null,
      locale: b.locale === "ar" ? "ar" : "en",
      page: str(b.page, LIMITS.page) || null,
    },
  };
}

const toMessage = (r: { id: bigint; kind: string; name: string; email: string; company: string | null; phone: string | null; answers: unknown; notes: string | null; message: string; locale: string; page: string | null; created_at: Date }): FormMessage => ({
  id: Number(r.id), kind: r.kind as MessageKind, name: r.name, email: r.email, company: r.company, phone: r.phone,
  answers: (r.answers ?? {}) as Record<string, string>, notes: r.notes, message: r.message, locale: r.locale === "ar" ? "ar" : "en", page: r.page,
  createdAt: r.created_at.toISOString(),
});

export async function insertMessage(m: NewMessage): Promise<FormMessage> {
  return toMessage(await prisma.form_message.create({ data: { ...m, answers: m.answers } }));
}

const KIND_NAME: Record<MessageKind, string> = { venture: "Venture Program", advisory: "Advisory", contact: "Contact" };

/** Tells every active owner and admin (the people who can open Messages) that a form message arrived. */
export async function notifyNewMessage(m: FormMessage) {
  const admins = await prisma.app_user_role.findMany({ where: { role: { in: ["OWNER", "ADMIN"] }, disabled_at: null }, select: { user_id: true } });
  if (!admins.length) return;
  const title = `New ${KIND_NAME[m.kind]} message from ${m.name}`.replace(/[\r\n]+/g, " ").slice(0, 200);
  await prisma.project_notification.createMany({ data: admins.map((a) => ({ user_id: a.user_id, kind: "NEW_MESSAGE", title, href: "/admin" })) });
}

export async function getMessage(id: number): Promise<FormMessage | null> {
  const row = await prisma.form_message.findUnique({ where: { id: BigInt(id) } });
  return row ? toMessage(row) : null;
}

const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // quote everything; neutralise spreadsheet formulas
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** Every message (newest first, capped) as CSV, with a UTF-8 BOM so Excel reads Arabic correctly. */
export async function messagesCsv(kind?: MessageKind, cap = 10_000) {
  const rows = await prisma.form_message.findMany({ where: kind ? { kind } : {}, orderBy: [{ created_at: "desc" }, { id: "desc" }], take: cap });
  const header = ["id", "sent_at", "form", "name", "email", "company", "phone", "language", "answers", "notes", "message", "page"];
  const lines = rows.map(toMessage).map((m) => [
    m.id, m.createdAt, m.kind, m.name, m.email, m.company, m.phone, m.locale,
    Object.entries(m.answers).map(([q, a]) => `${q}: ${a}`).join(" | "), m.notes, m.message, m.page,
  ].map(csvCell).join(","));
  return { csv: "﻿" + [header.join(","), ...lines].join("\r\n"), count: rows.length };
}

// The admin list (filters, search, paging) lives in lib/admin-data.ts with the other admin reads.
