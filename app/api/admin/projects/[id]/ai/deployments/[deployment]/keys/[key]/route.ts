import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
import { revokeKey } from "@/lib/telemetry/projects";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; deployment: string; key: string }> }) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id, deployment, key } = await params, user = await requireProjectEdit(request.headers, id);
    await revokeKey(id, deployment, key, user.id);
    return NextResponse.json({ ok: true }, { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
