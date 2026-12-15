import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/permissions";
import { listArchivedProjects } from "@/lib/projects";
import { privateHeaders, projectFailure } from "@/lib/projects-http";

/** Archived projects, newest first. Owners and admins only: nobody else can restore one. */
export async function GET(request: Request) {
  try { await requireAdmin(request.headers); return NextResponse.json({ projects: await listArchivedProjects() }, { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
