import { NextResponse } from "next/server";
import { requireProjectAccess, requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { grantPortalAccess, listPortalAccess } from "@/lib/client-portal";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
type Context = { params: Promise<{ id: string }> };

/** GET: who can open this project in the client portal. POST {contactId}: give a client contact access (project editors). */
export async function GET(request: Request, { params }: Context) {
  try { const { id } = await params; await requireProjectAccess(request.headers, id); return NextResponse.json({ access: await listPortalAccess(id) }, { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
export async function POST(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id } = await params; const user = await requireProjectEdit(request.headers, id);
    const input = await body(request);
    const granted = await grantPortalAccess(id, String(input.contactId ?? ""), user.id);
    return NextResponse.json({ granted, access: await listPortalAccess(id) }, { status: 201, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
