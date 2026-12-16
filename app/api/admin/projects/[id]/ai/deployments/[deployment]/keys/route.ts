import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
import { issueKey } from "@/lib/telemetry/projects";

/** A first key, or a new one in place of the old. The answer is the only time the key is readable. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; deployment: string }> }) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id, deployment } = await params, user = await requireProjectEdit(request.headers, id);
    return NextResponse.json(await issueKey(id, deployment, await body(request), user.id), { status: 201, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
