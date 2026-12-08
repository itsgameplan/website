import { assignThread, ignoreThread, threadDetail, unlinkThread } from "@/lib/intelligence/mailbox";
import { AccessError, isId } from "@/lib/intelligence/access";
import { readJson, withUser } from "@/lib/intelligence/http";

type Ctx = { params: Promise<{ id: string }> };
const valid = (id: string) => { if (!isId(id)) throw new AccessError("Thread not found.", 404); return id; };

/** Thread drawer: the owner, or members of a project it is shared with. */
export async function GET(req: Request, { params }: Ctx) { return withUser(req, "thread", async (user) => threadDetail(user, valid((await params).id))); }

/** POST {action:"assign", projectIds, share} | {action:"unlink", projectId} | {action:"ignore", rule:"thread"|"sender"|"domain"} */
export async function POST(req: Request, { params }: Ctx) {
  return withUser(req, "thread", async (user) => {
    const id = valid((await params).id);
    const body = await readJson(req);
    if (body.action === "assign") return assignThread(user, id, body.projectIds, body.share === true);
    if (body.action === "unlink") return unlinkThread(user, id, String(body.projectId ?? ""));
    if (body.action === "ignore") return ignoreThread(user, id, body.rule === "sender" || body.rule === "domain" ? body.rule : "thread");
    throw new AccessError("Unknown action.", 400);
  }, { write: true });
}
