/**
 * Fills an EMPTY local database with synthetic workspace data for browser checks and performance measurements:
 *   DATABASE_TARGET=local LOCAL_DATABASE_URL=postgres://… DEV_SEED_PASSWORD=… npx tsx scripts/dev-seed.ts
 * Run db:setup and db:migrate first. Refuses any database that is not on this machine, or that already has projects.
 * Everyone seeded here (staff and the portal client) signs in with DEV_SEED_PASSWORD. All names and addresses are invented.
 */
export {};

async function main() {
  const { databaseUrls } = await import("@/lib/database-url");
  const db = databaseUrls();
  const host = db.pooled ? new URL(db.pooled).hostname : "";
  if (db.target !== "local" || !["localhost", "127.0.0.1", "[::1]"].includes(host)) throw new Error("dev-seed only runs against a local database (DATABASE_TARGET=local).");
  const password = process.env.DEV_SEED_PASSWORD ?? "";
  if (password.length < 10) throw new Error("Set DEV_SEED_PASSWORD (10 characters or more).");
  const { pool } = await import("@/lib/db");
  const { auth } = await import("@/lib/auth");
  const { hashPassword } = await import("@/lib/passwords");
  const q = (text: string, params: unknown[] = []) => pool.query(text, params);
  try {
    if ((await q(`SELECT 1 FROM project LIMIT 1`)).rowCount) throw new Error("This database already has projects; nothing was changed.");
    const ctx = await auth.$context;
    const staff: Record<string, string> = {};
    for (const [key, name, role] of [["owner2", "Olive Owner", "OWNER"], ["admin", "Ada Admin", "ADMIN"], ["pm", "Petra Manager", "PROJECT_MANAGER"], ["pm2", "Paul Manager", "PROJECT_MANAGER"], ["member", "Mina Member", "MEMBER"], ["finance", "Finn Finance", "FINANCE"], ["sales", "Sally Sales", "SALES"], ["sales2", "Sami Sales", "SALES"]]) {
      const user = await ctx.internalAdapter.createUser({ email: `${key}@gameplan.example`, name, emailVerified: true }, { method: "admin" });
      await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: await ctx.password.hash(password) });
      await q(`INSERT INTO app_user_role(user_id,role) VALUES($1,$2)`, [user.id, role]);
      staff[key] = user.id;
    }
    await q(`INSERT INTO project_folder(name) VALUES('Retail clients'),('Sports clients'),('Internal')`);
    await q(`INSERT INTO project(slug,title,client_name,description,status,priority,start_date,due_date,folder_id,created_by,staging_url,updated_at)
      SELECT 'project-'||i, (ARRAY['Booking platform','Loyalty app','Ticketing site','Coach assistant','Fan portal'])[1+i%5]||' '||i, (ARRAY['Northwind','Falcon Sports','Delta Retail','Cairo Club'])[1+i%4],
        'Synthetic project '||i, (ARRAY['PLANNED','ACTIVE','ACTIVE','ON_HOLD','COMPLETED','CANCELLED'])[1+i%6], 'NORMAL', CURRENT_DATE-60, CURRENT_DATE-20+i, CASE WHEN i%3=0 THEN NULL ELSE 1+i%3 END, $1,
        CASE WHEN i%2=0 THEN 'https://staging.example.com/'||i END, now()-(i||' hours')::interval FROM generate_series(1,60) i`, [staff.admin]);
    await q(`INSERT INTO project_member(project_id,user_id,can_edit) SELECT id,$1,true FROM project WHERE id<=20`, [staff.pm]);
    await q(`INSERT INTO project_member(project_id,user_id,can_edit) SELECT id,$1,false FROM project WHERE id<=8`, [staff.member]);
    await q(`INSERT INTO project_member(project_id,user_id,can_edit) SELECT id,$1,false FROM project WHERE id BETWEEN 5 AND 30`, [staff.finance]);
    await q(`INSERT INTO project_milestone(project_id,title,due_date,position) SELECT p.id,'Milestone '||m,CURRENT_DATE+10*m,m FROM project p, generate_series(1,3) m`);
    // project 60 stays without tasks ("No tasks yet"); weights differ from counts so both calculations can be told apart
    await q(`INSERT INTO project_task(project_id,milestone_id,title,status,priority,weight,due_at,assignee_id,completed_at)
      SELECT p.id,(SELECT id FROM project_milestone m WHERE m.project_id=p.id AND m.position=1+t%3),'Task '||t,s.status,(ARRAY['LOW','NORMAL','HIGH'])[1+t%3],1+t%5,now()+((t-8)||' days')::interval,
        CASE WHEN p.id<=8 AND t%4=0 THEN $1 END, CASE WHEN s.status='DONE' THEN now() END
      FROM project p CROSS JOIN generate_series(1,40) t CROSS JOIN LATERAL (SELECT (ARRAY['TODO','IN_PROGRESS','BLOCKED','DONE'])[1+t%4] AS status) s WHERE p.id<60`, [staff.member]);
    await q(`INSERT INTO project_activity(project_id,actor_id,action,metadata,created_at) SELECT 1+i%60,$1,'task.updated','{"status":"DONE"}',now()-(i*5||' minutes')::interval FROM generate_series(1,4000) i`, [staff.pm]);
    await q(`INSERT INTO project_contract(project_id,value_minor,currency,plan,instalments,signed_at,collected_minor,monthly_minor,subscription_start)
      SELECT id,1000001*id,CASE WHEN id%5=0 THEN 'USD' ELSE 'EGP' END,CASE WHEN id%2=0 THEN 'INSTALMENTS' ELSE 'UPFRONT' END,CASE WHEN id%2=0 THEN 3 ELSE 1 END,CURRENT_DATE-40,300000*id,CASE WHEN id%4=0 THEN 50000 ELSE 0 END,CURRENT_DATE-10 FROM project WHERE id<=45`);
    await q(`INSERT INTO project_collection_event(project_id,currency,delta_minor) SELECT project_id,currency,collected_minor FROM project_contract`);
    await q(`INSERT INTO project_financial_summary(project_id,currency) SELECT id,'EGP' FROM project ON CONFLICT DO NOTHING`);
    await q(`UPDATE project_financial_summary SET calculated_at='2000-01-01'`); // rebuilt on the next finance read
    const client = (await q(`INSERT INTO client_account(email,name,password_hash) VALUES('client@northwind.example','Cleo Client',$1) RETURNING id`, [await hashPassword(password)])).rows[0].id;
    await q(`INSERT INTO project_client(project_id,client_id) VALUES(1,$1),(2,$1)`, [client]);
    // more than 500 comments, so paging and "latest first" are exercised
    await q(`INSERT INTO project_comment(project_id,author_id,client_author_id,body,created_at) SELECT 1,CASE WHEN i%3=0 THEN NULL ELSE $1 END,CASE WHEN i%3=0 THEN $2::bigint END,'Comment '||i,now()-((620-i)||' minutes')::interval FROM generate_series(1,620) i`, [staff.pm, client]);
    await q(`INSERT INTO form_message(kind,name,email,message,created_at) SELECT (ARRAY['venture','advisory','contact'])[1+i%3],'Visitor '||i,'visitor'||i||'@example.com','Synthetic enquiry '||i,now()-(i||' hours')::interval FROM generate_series(1,40) i`);
    await q(`INSERT INTO demo_folder(name) VALUES('Retail demos'),('Sports demos')`);
    await q(`INSERT INTO demo(title,url,description,folder_id) SELECT 'Demo '||i,'https://demo.example.com/'||i,'Synthetic demo',CASE WHEN i%3=0 THEN NULL ELSE 1+i%2 END FROM generate_series(1,12) i`);
    // Sally looks after demos 2-5, Sami after 6
    await q(`UPDATE demo SET owner_id=CASE WHEN id=6 THEN $2 ELSE $1 END WHERE id BETWEEN 2 AND 6`, [staff.sales, staff.sales2]);
    await q(`INSERT INTO project_demo_link(project_id,demo_id) VALUES(1,1)`);
    await q(`INSERT INTO project_demo_link(project_id,folder_id) VALUES(1,1)`);
    await q(`INSERT INTO project_notification(user_id,project_id,kind,title,href) SELECT $1,1,'NEW_COMMENT','New project comment','/admin/projects/1?tab=discussion' FROM generate_series(1,5)`, [staff.pm]);
    await q(`ANALYZE`);
    console.log("Seeded: 60 projects, 2,360 tasks, 620 comments on project 1. Staff: owner2|admin|pm|pm2|member|finance|sales|sales2@gameplan.example; portal: client@northwind.example.");
  } finally { await pool.end(); }
}

main().catch((error) => { console.error("dev-seed failed:", error instanceof Error ? error.message : error); process.exitCode = 1; });
