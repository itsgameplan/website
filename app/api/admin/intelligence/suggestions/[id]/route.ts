import { approveSuggestion, feedbackSuggestion, getSuggestion, linkSuggestionToTask, rejectSuggestion, revertSuggestion } from "@/lib/intelligence/suggestions";
import { AccessError, isId } from "@/lib/intelligence/access";
import { readJson, withUser } from "@/lib/intelligence/http";

type Ctx = { params: Promise<{ id: string }> };
const valid = (id: string) => { if (!isId(id)) throw new AccessError("Suggestion not found.", 404); return id; };
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function GET(req: Request, { params }: Ctx) { return withUser(req, "suggestion", async (user) => getSuggestion(user, valid((await params).id))); }

/**
 * POST {action:"approve", edited?, note?} | {action:"reject"|"dismiss", note?, feedback?} | {action:"feedback", feedback, note?} | {action:"link", taskId} | {action:"revert"}
 * Approval is enforced here, on the server, against the approver's current role; the browser's view is never trusted.
 */
export async function POST(req: Request, { params }: Ctx) {
  return withUser(req, "suggestion", async (user) => {
    const id = valid((await params).id);
    const b = await readJson(req);
    switch (b.action) {
      case "approve": return approveSuggestion(user, id, { edited: b.edited, note: text(b.note, 1000) });
      case "reject": return rejectSuggestion(user, id, "REJECT", text(b.note, 1000), typeof b.feedback === "string" ? b.feedback : null);
      case "dismiss": return rejectSuggestion(user, id, "DISMISS", text(b.note, 1000), typeof b.feedback === "string" ? b.feedback : null);
      case "feedback": await feedbackSuggestion(user, id, String(b.feedback ?? ""), text(b.note, 1000)); return { ok: true };
      case "link": return linkSuggestionToTask(user, id, b.taskId);
      case "revert": return revertSuggestion(user, id);
      default: throw new AccessError("Unknown action.", 400);
    }
  }, { write: true });
}
