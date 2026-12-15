import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/permissions";
import { ProjectError, restoreProject } from "@/lib/projects";
import { privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";

/** Brings an archived project back. The other project routes answer 404 while it is archived, so this one checks for an admin itself. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const user = await requireAdmin(request.headers);
    const { id } = await params;
    await restoreProject(id, user.id);
    return NextResponse.json({ ok: true }, { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
