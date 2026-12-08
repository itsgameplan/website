import { NextResponse } from "next/server";
import { requireProjectAccess, requireProjectEdit } from "@/lib/permissions";
import { addMilestone, ProjectError } from "@/lib/projects";
import { getProject } from "@/lib/admin-data";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context) { try { const {id}=await params; await requireProjectAccess(request.headers,id); return NextResponse.json({milestones:(await getProject(id)).milestones},{headers:privateHeaders}); } catch(error) { return projectFailure(error); } }
export async function POST(request:Request,{params}:Context) { try { if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403); const {id}=await params; const user=await requireProjectEdit(request.headers,id); const milestoneId=await addMilestone(id,await body(request),user.id); return NextResponse.json({id:milestoneId},{status:201,headers:privateHeaders}); } catch(error) { return projectFailure(error); } }
