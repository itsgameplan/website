import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
import { addDeployment } from "@/lib/telemetry/projects";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id } = await params, user = await requireProjectEdit(request.headers, id);
    return NextResponse.json({ id: await addDeployment(id, await body(request), user.id) }, { status: 201, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
