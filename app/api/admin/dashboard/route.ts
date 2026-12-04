import { NextResponse, type NextRequest } from "next/server";
import { pool } from "@/lib/db";
import { requireUser, isAdmin, PermissionError } from "@/lib/permissions";
import { listProjects } from "@/lib/projects";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req.headers);
    const projects = await listProjects(user.id, user.role, new URLSearchParams({ pageSize: "100", ...Object.fromEntries(new URL(req.url).searchParams) }));
    const visible = `p.archived=false AND ($2::boolean OR EXISTS (SELECT 1 FROM project_member pm WHERE pm.project_id=p.id AND pm.user_id=$1))`;
    const params = [user.id, isAdmin(user)];
    const [summary, tasks, milestones, activity, mine] = await Promise.all([
      pool.query<{ total: number; active: number; completed: number; overdue: number; overall_progress: number }>(`SELECT count(*)::int total, count(*) FILTER (WHERE p.status='ACTIVE')::int active, count(*) FILTER (WHERE p.status='COMPLETED')::int completed, count(*) FILTER (WHERE p.due_date<CURRENT_DATE AND p.status NOT IN ('COMPLETED','CANCELLED'))::int overdue,
        COALESCE(round(avg(COALESCE(t.progress,0))),0)::int overall_progress
        FROM project p LEFT JOIN LATERAL (SELECT CASE WHEN count(*)=0 THEN NULL ELSE 100.0*sum(CASE WHEN status='DONE' THEN weight ELSE 0 END)/sum(weight) END progress FROM project_task WHERE project_id=p.id) t ON true WHERE ${visible}`, params),
      pool.query(`SELECT t.id,t.project_id,t.title,t.status,t.due_at,p.title project_title FROM project_task t JOIN project p ON p.id=t.project_id WHERE ${visible} AND t.status!='DONE' AND t.due_at IS NOT NULL AND t.due_at<now()+interval '14 days' ORDER BY t.due_at LIMIT 20`, params),
      pool.query(`SELECT m.id,m.project_id,m.title,m.due_date,p.title project_title FROM project_milestone m JOIN project p ON p.id=m.project_id WHERE ${visible} AND m.due_date>=CURRENT_DATE AND m.due_date<CURRENT_DATE+14 ORDER BY m.due_date LIMIT 10`, params),
      pool.query(`SELECT a.id,a.project_id,a.action,a.created_at,p.title project_title FROM project_activity a JOIN project p ON p.id=a.project_id WHERE ${visible} ORDER BY a.created_at DESC LIMIT 10`, params),
      pool.query(`SELECT t.id,t.project_id,t.title,t.status,t.due_at,p.title project_title FROM project_task t JOIN project p ON p.id=t.project_id WHERE ${visible} AND t.assignee_id=$1 AND t.status!='DONE' ORDER BY t.due_at ASC NULLS LAST LIMIT 20`, params),
    ]);
    return NextResponse.json({ ...projects, summary: summary.rows[0], dueTasks: tasks.rows, nextMilestones: milestones.rows, recentActivity: activity.rows, myTasks: mine.rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PermissionError ? error.message : "Could not load dashboard." }, { status: error instanceof PermissionError ? error.status : 500, headers: { "Cache-Control": "no-store" } });
  }
}
