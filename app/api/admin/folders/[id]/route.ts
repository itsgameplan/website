import { NextResponse } from "next/server";
import { requireUser } from "@/lib/permissions";
import { deleteFolder, ProjectError, renameFolder } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";

type Context = { params: Promise<{ id: string }> };

async function manager(request: Request) {
  if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
  const user = await requireUser(request.headers);
  if (!["OWNER", "ADMIN", "PROJECT_MANAGER"].includes(user.role)) throw new ProjectError("Managing folders is not allowed.", 403);
  return user;
}
/** PATCH {name?, hue?}: rename and/or set the colour (hue 0-359, null = automatic). */
export async function PATCH(request: Request, { params }: Context) {
  try { await manager(request); return NextResponse.json(await renameFolder((await params).id, await body(request)), { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
/** DELETE: removes the folder; its projects stay and become unfiled. */
export async function DELETE(request: Request, { params }: Context) {
  try { await manager(request); await deleteFolder((await params).id); return NextResponse.json({ ok: true }, { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
