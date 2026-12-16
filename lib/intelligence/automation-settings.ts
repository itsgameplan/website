import { pool } from "@/lib/db";
import { AccessError, projectAccess, requireProjectView } from "@/lib/intelligence/access";
import { automationOf, enqueueDiscussion, registerEnquiry, retryWaiting, waitingMessages } from "@/lib/intelligence/events";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { AUTO_TASKS_PER_DAY } from "@/lib/intelligence/policy";
import { AUTOMATION_MODES, type AutomationMode } from "@/lib/intelligence/types";
import { markableMessage } from "@/lib/message-inbox";
import type { AppUser } from "@/lib/permissions";
import { lockProject, log, transaction } from "@/lib/project-writes";

/** What the AI may do with one project's messages: read by everyone on the project, changed by its editors. */
export async function getAutomation(user: AppUser, projectId: string) {
  const access = await requireProjectView(user, projectId);
  const [a, waiting, plan, today] = await Promise.all([
    automationOf(projectId), waitingMessages(projectId),
    pool.query(`SELECT 1 FROM project_plan_import WHERE project_id=$1 AND status='APPLIED' LIMIT 1`, [projectId]),
    pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_project_suggestion WHERE project_id=$1 AND type='CREATE_TASK' AND automatic='APPLIED' AND executed_at > now() - interval '1 day'`, [projectId]),
  ]);
  const flags = intelligenceFlags();
  return {
    mode: a.mode, portalMessages: a.portal, teamDiscussion: a.team, canEdit: access.edit, waiting, hasApprovedPlan: Boolean(plan.rowCount),
    aiOn: flags.claude && flags.suggestions, autoAllowed: flags.autoTasks, autoToday: today.rows[0].n, autoPerDay: AUTO_TASKS_PER_DAY,
  };
}

export async function updateAutomation(user: AppUser, projectId: string, input: Record<string, unknown>) {
  if (!(await requireProjectView(user, projectId)).edit) throw new AccessError("Project edit access required.", 403);
  const { mode, portalMessages: portal, teamDiscussion: team } = input;
  if (!(AUTOMATION_MODES as readonly unknown[]).includes(mode) || typeof portal !== "boolean" || typeof team !== "boolean") throw new AccessError("Choose a mode and which messages the AI may read.", 400);
  await transaction(async (db) => {
    await lockProject(db, projectId);
    // each permission starts now: switching something off and on again never reaches back
    await db.query(`INSERT INTO project_automation AS a (project_id,mode,portal_messages,team_discussion,auto_since,portal_since,team_since,updated_by)
        VALUES($1,$2::text,$3,$4,CASE WHEN $2::text='AUTO_CREATE_SAFE_TASKS' THEN now() END,CASE WHEN $3 THEN now() END,CASE WHEN $4 THEN now() END,$5)
      ON CONFLICT(project_id) DO UPDATE SET mode=EXCLUDED.mode, portal_messages=EXCLUDED.portal_messages, team_discussion=EXCLUDED.team_discussion, updated_by=EXCLUDED.updated_by, updated_at=now(),
        auto_since=CASE WHEN a.mode=EXCLUDED.mode THEN a.auto_since ELSE EXCLUDED.auto_since END,
        portal_since=CASE WHEN a.portal_messages AND EXCLUDED.portal_messages AND a.mode<>'DISABLED' THEN a.portal_since ELSE EXCLUDED.portal_since END,
        team_since=CASE WHEN a.team_discussion AND EXCLUDED.team_discussion AND a.mode<>'DISABLED' THEN a.team_since ELSE EXCLUDED.team_since END`,
      [projectId, mode as AutomationMode, portal, team, user.id]);
    await log(db, projectId, user.id, "automation.updated", { mode, portalMessages: portal, teamDiscussion: team });
  });
  return getAutomation(user, projectId);
}

/** Reads the waiting messages again, after the AI failed or the budget was raised. */
export async function retryAutomation(user: AppUser, projectId: string) {
  if (!(await requireProjectView(user, projectId)).edit) throw new AccessError("Project edit access required.", 403);
  return retryWaiting(projectId);
}

/**
 * Files a website message under a project, so the AI may read it for that project. Nothing is guessed: a person picks the
 * project, and needs edit access to it (the route also requires an administrator, like the rest of Messages).
 */
export async function addEnquiryToProject(user: AppUser, messageId: number, projectId: string) {
  const message = await markableMessage(messageId);
  const access = await projectAccess(user, projectId);
  if (!access.view) throw new AccessError("Project not found.", 404);
  if (!access.edit) throw new AccessError("Project edit access required.", 403);
  if ((await automationOf(projectId)).mode === "DISABLED") throw new AccessError("The AI is switched off for this project's messages. Change that in its Communications tab first.", 409);
  const added = await transaction(async (db) => {
    await lockProject(db, projectId);
    const isNew = await registerEnquiry(message, projectId, user.id, db);
    if (isNew) await log(db, projectId, user.id, "enquiry.added", { messageId });
    return isNew;
  });
  const flags = intelligenceFlags(), reading = flags.claude && flags.suggestions;
  if (added && reading) await enqueueDiscussion(projectId, `enquiry:${messageId}`, 0);
  return { added, reading };
}
