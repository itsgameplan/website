import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { updateMilestone, deleteMilestone, ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
type Context={params:Promise<{id:string;milestoneId:string}>};
export async function PATCH(request:Request,{params}:Context) { try { if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403); const {id,milestoneId}=await params; const user=await requireProjectEdit(request.headers,id); await updateMilestone(id,milestoneId,await body(request),user.id); return NextResponse.json({ok:true},{headers:privateHeaders}); } catch(error) { return projectFailure(error); } }
export async function DELETE(request:Request,{params}:Context) { try { if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403); const {id,milestoneId}=await params; const user=await requireProjectEdit(request.headers,id); await deleteMilestone(id,milestoneId,user.id); return NextResponse.json({ok:true},{headers:privateHeaders}); } catch(error) { return projectFailure(error); } }
