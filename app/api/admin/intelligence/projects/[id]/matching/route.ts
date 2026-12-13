import { addMatchingEntry, projectMatching, removeMatchingEntry, setTracking } from "@/lib/intelligence/mailbox";
import { AccessError, isId } from "@/lib/intelligence/access";
import { readJson, withUser } from "@/lib/intelligence/http";

type Ctx = { params: Promise<{ id: string }> };
const valid = (id: string) => { if (!isId(id)) throw new AccessError("Project not found.", 404); return id; };

/** Project contacts (addresses, domains) and matching rules (reference, label, alias, keyword). */
export async function GET(req: Request, { params }: Ctx) { return withUser(req, "matching", async (user) => projectMatching(user, valid((await params).id))); }
export async function POST(req: Request, { params }: Ctx) { return withUser(req, "matching", async (user) => addMatchingEntry(user, valid((await params).id), await readJson(req)), { write: true, status: 201 }); }
/** PATCH {value} starts tracking an address or domain on this project; PATCH {id, track:false} stops. Project editors only. */
export async function PATCH(req: Request, { params }: Ctx) { return withUser(req, "matching", async (user) => setTracking(user, valid((await params).id), await readJson(req)), { write: true }); }
/** DELETE {type:"contact"|"rule", id} */
export async function DELETE(req: Request, { params }: Ctx) {
  return withUser(req, "matching", async (user) => {
    const b = await readJson(req);
    return removeMatchingEntry(user, valid((await params).id), { type: b.type === "contact" ? "contact" : "rule", id: String(b.id ?? "") });
  }, { write: true });
}
