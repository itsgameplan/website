import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { deleteContact, listContacts, updateContact } from "@/lib/contacts";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
type Context = { params: Promise<{ id: string; contactId: string }> };

/** PATCH {name,email,phone?,title?}: edit a client contact. DELETE: remove it. Project editors only. */
export async function PATCH(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id, contactId } = await params; const user = await requireProjectEdit(request.headers, id);
    await updateContact(id, contactId, user.id, await body(request));
    return NextResponse.json({ contacts: await listContacts(id) }, { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
export async function DELETE(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id, contactId } = await params; const user = await requireProjectEdit(request.headers, id);
    await deleteContact(id, contactId, user.id);
    return NextResponse.json({ contacts: await listContacts(id) }, { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
