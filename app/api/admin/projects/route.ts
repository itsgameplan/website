import { NextResponse } from "next/server";
import { isAdmin, requireUser } from "@/lib/permissions";
import { createProject, ProjectError } from "@/lib/projects";
import { listProjects } from "@/lib/admin-data";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";

export async function GET(request: Request) {
  try { const user=await requireUser(request.headers); return NextResponse.json(await listProjects(user,new URL(request.url).searchParams),{headers:privateHeaders}); }
  catch(error) { return projectFailure(error); }
}
export async function POST(request: Request) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403);
    const user=await requireUser(request.headers);
    if (!["OWNER","ADMIN","PROJECT_MANAGER"].includes(user.role)) throw new ProjectError("Project creation is not allowed.",403);
    const input=await body(request);
    if (Array.isArray(input.demoLinks) && input.demoLinks.length && !isAdmin(user)) throw new ProjectError("Only admins can link demos.",403);
    const id=await createProject(input,user.id);
    return NextResponse.json({id},{status:201,headers:privateHeaders});
  } catch(error) { return projectFailure(error); }
}
