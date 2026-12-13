import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { moveProjectToFolder, ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";

/** PUT {folderId}: files the project under a folder (null = unfiled). Drag and drop and the folder menu both call this. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id } = await params;
    const user = await requireProjectEdit(request.headers, id);
    await moveProjectToFolder(id, (await body(request)).folderId, user.id);
    return NextResponse.json({ ok: true }, { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
