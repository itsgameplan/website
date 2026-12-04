import { NextResponse } from "next/server";
import { requireUser } from "@/lib/permissions";
import { createProject, listProjects, ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";

export async function GET(request: Request) {
  try { const user=await requireUser(request.headers); return NextResponse.json(await listProjects(user.id,user.role,new URL(request.url).searchParams),{headers:privateHeaders}); }
  catch(error) { return projectFailure(error); }
}
export async function POST(request: Request) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403);
    const user=await requireUser(request.headers);
    if (!["OWNER","ADMIN","PROJECT_MANAGER"].includes(user.role)) throw new ProjectError("Project creation is not allowed.",403);
    const id=await createProject(await body(request),user.id);
    return NextResponse.json({id},{status:201,headers:privateHeaders});
  } catch(error) { return projectFailure(error); }
}
