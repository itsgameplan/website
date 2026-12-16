import { NextResponse } from "next/server";
import { PermissionError, requireFinanceAccess, requireProjectAccess, requireProjectEdit } from "@/lib/permissions";
import { ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
import { readAi, saveAiConfig } from "@/lib/telemetry/projects";

type Context = { params: Promise<{ id: string }> };
const allowed = (check: Promise<unknown>) => check.then(() => true, (error) => { if (error instanceof PermissionError) return false; throw error; });

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    await requireProjectAccess(request.headers, id);
    const [edit, finance] = await Promise.all([allowed(requireProjectEdit(request.headers, id)), allowed(requireFinanceAccess(request.headers, id))]);
    return NextResponse.json(await readAi(id, { edit, finance }), { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
export async function PUT(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const { id } = await params, user = await requireProjectEdit(request.headers, id), finance = await allowed(requireFinanceAccess(request.headers, id));
    await saveAiConfig(id, await body(request), user.id, { finance });
    return NextResponse.json(await readAi(id, { edit: true, finance }), { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
