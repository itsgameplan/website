import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
import { updateDeployment } from "@/lib/telemetry/projects";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; deployment: string }> }) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id, deployment } = await params, user = await requireProjectEdit(request.headers, id);
    await updateDeployment(id, deployment, await body(request), user.id);
    return NextResponse.json({ ok: true }, { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
