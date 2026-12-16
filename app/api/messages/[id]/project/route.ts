import { AccessError, isId } from "@/lib/intelligence/access";
import { addEnquiryToProject } from "@/lib/intelligence/automation-settings";
import { readJson, withUser } from "@/lib/intelligence/http";
import { PermissionError } from "@/lib/permissions";
import { isAdminRole } from "@/lib/roles";

/** POST /api/messages/:id/project {projectId} — admins, same-origin: files a website message under a project for the AI to read. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withUser(req, "enquiry", async (user) => {
    if (!isAdminRole(user.role)) throw new PermissionError("Access denied.", 403);
    const { id } = await params, { projectId } = await readJson(req);
    if (!isId(id) || !Number.isSafeInteger(Number(id))) throw new AccessError("Message not found.", 404);
    if (!isId(projectId)) throw new AccessError("Choose a project.", 400);
    return addEnquiryToProject(user, Number(id), projectId);
  }, { write: true });
}
