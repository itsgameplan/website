import { NextResponse } from "next/server";
import { requireUser } from "@/lib/permissions";
import { createFolder, ProjectError } from "@/lib/projects";
import { listFolders } from "@/lib/admin-data";
import { body, privateHeaders, projectFailure, sameOrigin } from "@/lib/projects-http";

/** Folders group projects on the Projects page. Everyone sees them (with counts of their own visible projects). */
export async function GET(request: Request) {
  try { const user = await requireUser(request.headers); return NextResponse.json(await listFolders(user), { headers: privateHeaders }); }
  catch (error) { return projectFailure(error); }
}
/** POST {name}: owners, admins and project managers (the roles that can create projects). */
export async function POST(request: Request) {
  try {
    if (!sameOrigin(request)) throw new ProjectError("Invalid request origin.", 403);
    const user = await requireUser(request.headers);
    if (!["OWNER", "ADMIN", "PROJECT_MANAGER"].includes(user.role)) throw new ProjectError("Creating folders is not allowed.", 403);
    return NextResponse.json(await createFolder(await body(request), user.id), { status: 201, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
