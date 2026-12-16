import { AccessError, isId } from "@/lib/intelligence/access";
import { getAutomation, retryAutomation, updateAutomation } from "@/lib/intelligence/automation-settings";
import { readJson, withUser } from "@/lib/intelligence/http";

type Ctx = { params: Promise<{ id: string }> };
const valid = (id: string) => { if (!isId(id)) throw new AccessError("Project not found.", 404); return id; };

/** What the AI may do with this project's messages, and how many wait. */
export async function GET(req: Request, { params }: Ctx) { return withUser(req, "automation", async (user) => getAutomation(user, valid((await params).id))); }
/** PUT {mode, portalMessages, teamDiscussion}. Project editors only. */
export async function PUT(req: Request, { params }: Ctx) { return withUser(req, "automation", async (user) => updateAutomation(user, valid((await params).id), await readJson(req)), { write: true }); }
/** POST: read the waiting messages again. Project editors only. */
export async function POST(req: Request, { params }: Ctx) { return withUser(req, "automation", async (user) => retryAutomation(user, valid((await params).id)), { write: true, status: 202 }); }
