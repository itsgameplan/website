import { pool } from "@/lib/db";
import { gmail } from "@/lib/intelligence/gmail-client";
import { AccessError, isId, requireThreadView } from "@/lib/intelligence/access";
import { errorResponse, noStore } from "@/lib/intelligence/http";
import { intelligenceFlags, FeatureDisabledError } from "@/lib/intelligence/flags";
import { requireUser } from "@/lib/permissions";

const MAX_BYTES = 20 * 1024 * 1024;
type Ctx = { params: Promise<{ id: string }> };

/**
 * Authorised attachment download: fetched on demand from the owner's mailbox, never stored, never rendered inline
 * (always a download with a neutral content type), size-limited. Content is not analysed.
 */
export async function GET(req: Request, { params }: Ctx) {
  try {
    if (!intelligenceFlags().gmail) throw new FeatureDisabledError("Gmail integration");
    const user = await requireUser(req.headers);
    const { id } = await params;
    if (!isId(id)) throw new AccessError("Attachment not found.", 404);
    const { rows } = await pool.query<{ thread_id: string; connection_id: string; gmail_message_id: string; gmail_attachment_id: string | null; filename: string; byte_size: string }>(
      `SELECT m.thread_id, m.connection_id, m.gmail_message_id, a.gmail_attachment_id, a.filename, a.byte_size FROM email_attachment a JOIN email_message m ON m.id=a.message_id WHERE a.id=$1 AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE'`, [id]);
    const a = rows[0];
    if (!a || !a.gmail_attachment_id) throw new AccessError("Attachment not found.", 404);
    await requireThreadView(user, String(a.thread_id));
    if (Number(a.byte_size) > MAX_BYTES) throw new AccessError("Attachment is too large to download here; open it in Gmail.", 400);
    const data = await gmail.attachment(String(a.connection_id), a.gmail_message_id, a.gmail_attachment_id);
    const bytes = Buffer.from(data.data.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (bytes.length > MAX_BYTES) throw new AccessError("Attachment is too large.", 400);
    const name = a.filename.replace(/[^\w.\- ()]/g, "_").slice(0, 150) || "attachment";
    return new Response(bytes, { headers: { ...noStore, "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${name}"`, "Content-Security-Policy": "sandbox" } });
  } catch (error) { return errorResponse(error, "attachment"); }
}
