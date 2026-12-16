import { NextResponse } from "next/server";
import { isAdmin, requireProjectAccess, requireProjectEdit } from "@/lib/permissions";
import { archiveProject, updateProject, ProjectError } from "@/lib/projects";
import { getProject } from "@/lib/admin-data";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";

type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context) {
  try { const {id}=await params; await requireProjectAccess(request.headers,id); return NextResponse.json(await getProject(id),{headers:privateHeaders}); }
  catch(error) { return projectFailure(error); }
}
export async function PATCH(request:Request,{params}:Context) {
  try { if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403); const {id}=await params; const user=await requireProjectEdit(request.headers,id); await updateProject(id,await body(request),user.id,{admin:isAdmin(user)}); return NextResponse.json(await getProject(id),{headers:privateHeaders}); }
  catch(error) { return projectFailure(error); }
}
export async function DELETE(request:Request,{params}:Context) {
  try { if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403); const {id}=await params; const user=await requireProjectEdit(request.headers,id); await archiveProject(id,user.id); return NextResponse.json({ok:true},{headers:privateHeaders}); }
  catch(error) { return projectFailure(error); }
}
