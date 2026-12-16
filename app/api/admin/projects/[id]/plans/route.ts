import { after, NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { MAX_FILE_BYTES } from "@/lib/planning/documents";
import { PlanError } from "@/lib/planning/errors";
import { planBody, planFailure } from "@/lib/planning/http";
import { startPlanJob } from "@/lib/planning/process";
import { createImport, listImports } from "@/lib/planning/store";
import { privateHeaders, sameOrigin } from "@/lib/projects-http";

type Context = { params: Promise<{ id: string }> };
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

/** Plans are internal working documents: only people who may edit the project see or import them. */
export async function GET(request: Request, { params }: Context) {
  try { const { id } = await params; await requireProjectEdit(request.headers, id); return NextResponse.json(await listImports(id), { headers: privateHeaders }); }
  catch (error) { return planFailure(error); }
}
export async function POST(request: Request, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new PlanError("Invalid request origin.", 403);
    const { id } = await params, user = await requireProjectEdit(request.headers, id);
    let input;
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (Number(request.headers.get("content-length")) > MAX_FILE_BYTES + 100_000) throw new PlanError("The file must be 10 MB or smaller.", 413);
      const form = await request.formData().catch(() => { throw new PlanError("The upload could not be read."); }), file = form.get("file");
      if (!(file instanceof File)) throw new PlanError("Choose a file.");
      input = { file, revises: str(form.get("revises")) };
    } else { const body = await planBody(request); input = { text: str(body.text), revises: str(body.revises) }; }
    const made = await createImport(id, input, user.id);
    if (made.queued) after(() => startPlanJob(made.id));
    return NextResponse.json(made, { status: made.created ? 201 : 200, headers: privateHeaders });
  } catch (error) { return planFailure(error); }
}
