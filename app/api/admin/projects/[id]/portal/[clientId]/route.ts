import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { listPortalAccess, resetPortalPassword, revokePortalAccess } from "@/lib/client-portal";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
type Context = { params: Promise<{ id: string; clientId: string }> };

/** PATCH {resetPassword:true}: a new portal password (returned once). DELETE: remove this project from the client. */
export async function PATCH(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id, clientId } = await params; const user = await requireProjectEdit(request.headers, id);
    if ((await body(request)).resetPassword !== true) throw new ProjectError("Nothing to change.");
    return NextResponse.json({ reset: await resetPortalPassword(id, clientId, user) }, { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
export async function DELETE(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id, clientId } = await params; const user = await requireProjectEdit(request.headers, id);
    await revokePortalAccess(id, clientId, user.id);
    return NextResponse.json({ access: await listPortalAccess(id) }, { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
