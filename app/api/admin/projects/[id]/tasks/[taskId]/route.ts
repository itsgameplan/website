import { NextResponse } from "next/server";
import { requireProjectAccess, requireProjectEdit } from "@/lib/permissions";
import { updateTask, deleteTask, ProjectError } from "@/lib/projects";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
type Context={params:Promise<{id:string;taskId:string}>};
export async function PATCH(request:Request,{params}:Context) { try { if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403); const {id,taskId}=await params; const user=await requireProjectAccess(request.headers,id); let assignedOnly=true; try { await requireProjectEdit(request.headers,id); assignedOnly=false; } catch {} await updateTask(id,taskId,await body(request),user.id,assignedOnly); return NextResponse.json({ok:true},{headers:privateHeaders}); } catch(error) { return projectFailure(error); } }
export async function DELETE(request:Request,{params}:Context) { try { if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403); const {id,taskId}=await params; const user=await requireProjectEdit(request.headers,id); await deleteTask(id,taskId,user.id); return NextResponse.json({ok:true},{headers:privateHeaders}); } catch(error) { return projectFailure(error); } }
