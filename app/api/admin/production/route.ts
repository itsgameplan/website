import { NextResponse } from "next/server";
import { requireUser } from "@/lib/permissions";
import { privateHeaders, projectFailure } from "@/lib/projects-http";
import { overview } from "@/lib/telemetry/reporting";

/** Production Intelligence over every AI project the caller may open; amounts only where they have finance access. */
export async function GET(request: Request) {
  try { return NextResponse.json(await overview(await requireUser(request.headers), new URL(request.url).searchParams), { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
