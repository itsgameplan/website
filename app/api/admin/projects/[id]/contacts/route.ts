import { NextResponse } from "next/server";
import { requireProjectAccess, requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { addContact, listContacts } from "@/lib/contacts";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
type Context = { params: Promise<{ id: string }> };

/** GET: the project's client contacts (anyone who can see the project). POST {name,email,phone?,title?}: add one (project editors). */
export async function GET(request: Request, { params }: Context) {
  try { const { id } = await params; await requireProjectAccess(request.headers, id); return NextResponse.json({ contacts: await listContacts(id) }, { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
export async function POST(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id } = await params; const user = await requireProjectEdit(request.headers, id);
    await addContact(id, user.id, await body(request));
    return NextResponse.json({ contacts: await listContacts(id) }, { status: 201, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
