import { NextResponse } from "next/server";
import { isAdmin, requireProjectAccess, type AppUser } from "@/lib/permissions";
import { linkDemos, projectDemos, unlinkDemo } from "@/lib/project-demos";
import { ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";

type Context = { params: Promise<{ id: string }> };

/** Demos linked to a project. GET: everyone with access to the project. POST {targets:[{kind,id}]} and DELETE {kind,id}: admins. */
export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    await requireProjectAccess(request.headers, id);
    return NextResponse.json(await projectDemos(id), { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}

async function change(request: Request, { params }: Context, run: (id: string, input: Record<string, unknown>, user: AppUser) => Promise<void>) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id } = await params;
    const user = await requireProjectAccess(request.headers, id);
    if (!isAdmin(user)) throw new ProjectError("Only admins can link demos.", 403);
    await run(id, await body(request), user);
    return NextResponse.json(await projectDemos(id), { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}

export async function POST(request: Request, context: Context) {
  return change(request, context, (id, input, user) => linkDemos(id, input.targets, user.id));
}
export async function DELETE(request: Request, context: Context) {
  return change(request, context, (id, input, user) => unlinkDemo(id, input, user.id));
}
