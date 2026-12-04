import { NextResponse } from "next/server";
import { requireProjectEdit } from "@/lib/permissions";
import { removeProjectMember, ProjectError } from "@/lib/projects";
import { privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";
type Context={params:Promise<{id:string;userId:string}>};
export async function DELETE(request:Request,{params}:Context) { try { if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.",403); const {id,userId}=await params; const user=await requireProjectEdit(request.headers,id); await removeProjectMember(id,userId,user.id); return NextResponse.json({ok:true},{headers:privateHeaders}); } catch(error) { return projectFailure(error); } }
