import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addProject, addUser, enableAll } from "./helpers/seed";

/** Project discussion and documents: paging, moderation, deletion, notifications, archived projects. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let collab: typeof import("@/lib/collaboration");
let portal: typeof import("@/lib/client-portal");
let contacts: typeof import("@/lib/contacts");
before(async () => {
  enableAll();
  db = await installTestDatabase();
  collab = await import("@/lib/collaboration");
  portal = await import("@/lib/client-portal");
  contacts = await import("@/lib/contacts");
});
after(async () => { await db.db.close(); });

const viewer = (userId: string, canModerate = false) => ({ userId, canModerate });

/** n comments whose timestamps repeat in groups of ten and differ by one MICROsecond between groups. */
async function bulkComments(project: string, author: string, n: number) {
  await db.pool.query(`INSERT INTO project_comment(project_id,author_id,body,created_at)
    SELECT $1,$2,'c'||g,TIMESTAMPTZ '2026-01-01 00:00:00+00' + ((g/10) * interval '1 microsecond') FROM generate_series(1,$3::int) g`, [project, author, n]);
}

test("the discussion pages newest-first and shows every comment exactly once, even past 500 and with equal timestamps", async () => {
  await addUser(db.pool, "pm", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "big", "Big", "Big", [{ id: "pm", canEdit: true }]);
  await bulkComments(project, "pm", 523);

  const first = await collab.listComments(project, viewer("pm"));
  assert.equal(first.comments.length, 50);
  assert.equal(first.hasMore, true);
  assert.equal(first.comments.at(-1)!.body, "c523", "the NEWEST comment is on the first page (the old query returned the oldest 500)");
  assert.deepEqual(first.comments.map((c) => c.id), [...first.comments.map((c) => c.id)].sort((a, b) => Number(a) - Number(b)), "oldest first within a page");

  const seen: string[] = [...first.comments.map((c) => c.id)].reverse();
  let cursor = first.nextCursor;
  let pages = 1;
  while (cursor) {
    const page = await collab.listComments(project, viewer("pm"), { before: cursor });
    seen.push(...page.comments.map((c) => c.id).reverse());
    cursor = page.hasMore ? page.nextCursor : null;
    pages++;
  }
  assert.equal(pages, 11);
  assert.equal(seen.length, 523);
  assert.equal(new Set(seen).size, 523, "no comment twice");
  const all = (await db.pool.query(`SELECT id FROM project_comment WHERE project_id=$1`, [project])).rows.map((r) => String(r.id));
  assert.deepEqual([...seen].sort(), [...all].sort(), "no comment missing");
  assert.deepEqual(seen, [...seen].sort((a, b) => Number(b) - Number(a)), "strictly newest to oldest across pages");

  const bad = ["!", "not-a-cursor", Buffer.from("2026-01-01|5").toString("base64url"), Buffer.from("2026-01-01T00:00:00.000000Z|0").toString("base64url"), "x".repeat(200)];
  for (const cursorValue of bad) await assert.rejects(collab.listComments(project, viewer("pm"), { before: cursorValue }), /Invalid page cursor/);
});

test("a page after the cursor never repeats or skips rows with identical timestamps (page size 1 and 3)", async () => {
  const project = await addProject(db.pool, "ties", "Ties", "Ties", [{ id: "pm", canEdit: true }]);
  await db.pool.query(`INSERT INTO project_comment(project_id,author_id,body,created_at) SELECT $1,'pm','t'||g,TIMESTAMPTZ '2026-02-01 10:00:00.123456+00' FROM generate_series(1,17) g`, [project]);
  for (const limit of [1, 3]) {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof collab.listComments>> = await collab.listComments(project, viewer("pm"), { before: cursor, limit });
      seen.push(...page.comments.map((c) => c.body!));
      cursor = page.hasMore ? page.nextCursor : null;
    } while (cursor);
    assert.equal(seen.length, 17);
    assert.equal(new Set(seen).size, 17);
  }
});

test("a link to an old comment loads it and everything after it", async () => {
  const project = await addProject(db.pool, "old", "Old", "Old", [{ id: "pm", canEdit: true }]);
  await bulkComments(project, "pm", 120);
  const oldest = (await db.pool.query(`SELECT id FROM project_comment WHERE project_id=$1 ORDER BY created_at, id LIMIT 1`, [project])).rows[0].id;
  const jump = await collab.listComments(project, viewer("pm"), { around: String(oldest) });
  assert.equal(jump.comments.length, 120);
  assert.equal(jump.comments[0].id, String(oldest));
  assert.equal(jump.hasMore, false);
  assert.equal(jump.reached, true);
  const middle = (await db.pool.query(`SELECT id FROM project_comment WHERE project_id=$1 ORDER BY created_at, id OFFSET 59 LIMIT 1`, [project])).rows[0].id;
  const half = await collab.listComments(project, viewer("pm"), { around: String(middle) });
  assert.equal(half.comments.length, 61);
  assert.equal(half.hasMore, true);
  const rest = await collab.listComments(project, viewer("pm"), { before: half.nextCursor, limit: 100 });
  assert.equal(rest.comments.length + half.comments.length, 120, "paging back from a jump joins up with nothing missing");
  await assert.rejects(collab.listComments(project, viewer("pm"), { around: "999999" }), /not found/);
  await assert.rejects(collab.listComments(project, viewer("pm"), { around: "abc" }), /not found/);
});

test("deleting a comment hides its text, mentions and attachments from every reader but keeps the record; only its author edits", async () => {
  await addUser(db.pool, "boss", "ADMIN");
  await addUser(db.pool, "lead", "PROJECT_MANAGER");
  await addUser(db.pool, "dev", "MEMBER");
  const project = await addProject(db.pool, "mod", "Mod", "Mod", [{ id: "lead", canEdit: true }, { id: "dev" }, { id: "boss" }]);
  const doc = (await db.pool.query(`INSERT INTO project_document(project_id,uploaded_by,original_name,content_type,byte_size,object_key) VALUES($1,'dev','spec.pdf','application/pdf',10,'k/spec') RETURNING id`, [project])).rows[0].id;
  const id = await collab.addComment(project, "dev", "Secret plan for @lead", ["lead"], undefined, [String(doc)]);

  let seen = (await collab.listComments(project, viewer("dev"))).comments.find((c) => c.id === id)!;
  assert.deepEqual([seen.can_edit, seen.can_delete], [true, true]);
  seen = (await collab.listComments(project, viewer("lead", true))).comments.find((c) => c.id === id)!;
  assert.deepEqual([seen.can_edit, seen.can_delete], [false, true], "a moderator may delete but not rewrite someone's comment");
  seen = (await collab.listComments(project, viewer("boss", false))).comments.find((c) => c.id === id)!;
  assert.deepEqual([seen.can_edit, seen.can_delete], [false, false]);
  assert.deepEqual(seen.mentions, ["lead"]);
  assert.deepEqual(seen.attachments.map((a) => a.name), ["spec.pdf"]);

  await assert.rejects(collab.editComment(project, id, "lead", true, "Rewritten by the lead"), /only edit your own/);
  await assert.rejects(collab.editComment(project, id, "boss", false, null), /can't delete/);
  await assert.rejects(collab.editComment(project, id, "dev", false, "  "), /1–5000/);
  await collab.editComment(project, id, "dev", false, "Secret plan v2 for @lead");
  const edited = (await collab.listComments(project, viewer("dev"))).comments.find((c) => c.id === id)!;
  assert.equal(edited.body, "Secret plan v2 for @lead");
  assert.ok(edited.edited_at);

  assert.equal((await db.pool.query(`SELECT 1 FROM project_notification WHERE user_id='lead' AND href LIKE '%#comment-${id}'`)).rowCount, 1);
  await collab.editComment(project, id, "lead", true, null);
  const gone = (await collab.listComments(project, viewer("dev"))).comments.find((c) => c.id === id)!;
  assert.equal(gone.body, null);
  assert.deepEqual(gone.mentions, []);
  assert.deepEqual(gone.attachments, []);
  assert.deepEqual([gone.can_edit, gone.can_delete], [false, false]);
  assert.ok(!JSON.stringify(gone).includes("Secret"));
  assert.equal((await db.pool.query(`SELECT body FROM project_comment WHERE id=$1`, [id])).rows[0].body, "Secret plan v2 for @lead", "deleting hides the comment; it never destroys the stored record");
  assert.equal((await db.pool.query(`SELECT 1 FROM project_notification WHERE href LIKE '%#comment-${id}'`)).rowCount, 0);
  await assert.rejects(collab.editComment(project, id, "dev", false, "again"), /not found/);
});

test("staff can remove a client's message but never rewrite it", async () => {
  await addUser(db.pool, "mgr", "PROJECT_MANAGER");
  const project = await addProject(db.pool, "cm", "Client msg", "Acme", [{ id: "mgr", canEdit: true }]);
  await contacts.addContact(project, "mgr", { name: "Cleo", email: "cleo@acme.example" });
  const granted = await portal.grantPortalAccess(project, (await contacts.listContacts(project))[0].id, "mgr");
  const me = { id: granted.clientId, name: "Cleo", email: "cleo@acme.example" };
  const id = await portal.addClientComment(me, project, "Please change the logo");
  const row = (await collab.listComments(project, viewer("mgr", true))).comments.find((c) => c.id === id)!;
  assert.equal(row.from_client, true);
  assert.deepEqual([row.can_edit, row.can_delete], [false, true]);
  await assert.rejects(collab.editComment(project, id, "mgr", true, "Please keep the logo"), /client's message can't be edited/);
  await collab.editComment(project, id, "mgr", true, null);
  assert.equal((await portal.clientComments(me, project)).comments.find((c) => c.id === id)?.body, null);
  const log = await db.pool.query(`SELECT metadata FROM project_activity WHERE project_id=$1 AND action='COMMENT_DELETED'`, [project]);
  assert.equal(log.rows.length, 1);
});

test("notifications go once to active members only; archived projects take nothing new", async () => {
  await addUser(db.pool, "a", "PROJECT_MANAGER");
  await addUser(db.pool, "b", "MEMBER");
  await addUser(db.pool, "c", "MEMBER");
  await addUser(db.pool, "gone", "MEMBER");
  const project = await addProject(db.pool, "notes", "Notes", "N", [{ id: "a", canEdit: true }, { id: "b" }, { id: "c" }, { id: "gone" }]);
  await db.pool.query(`UPDATE app_user_role SET disabled_at=now() WHERE user_id='gone'`);
  await collab.addComment(project, "a", "Hello @b and @gone and @a", ["b", "gone", "a"]);
  const rows = (await db.pool.query(`SELECT user_id, kind FROM project_notification WHERE project_id=$1 ORDER BY user_id`, [project])).rows;
  assert.deepEqual(rows.map((r) => [r.user_id, r.kind]), [["b", "MENTION"], ["c", "NEW_COMMENT"]], "one each; none for the author or the disabled member");

  const doc = (await db.pool.query(`INSERT INTO project_document(project_id,uploaded_by,original_name,content_type,byte_size,object_key) VALUES($1,'a','brief.txt','text/plain',5,'k/brief') RETURNING id`, [project])).rows[0].id;
  const docId = String(doc);
  await db.pool.query(`DELETE FROM project_notification`);
  await collab.assignDocument(project, docId, "a", ["a", "b"], null);
  assert.deepEqual((await db.pool.query(`SELECT user_id FROM project_notification`)).rows.map((r) => r.user_id), ["b"], "assigning yourself is not announced to yourself");
  await collab.assignDocument(project, docId, "a", ["b"], null);
  assert.equal((await db.pool.query(`SELECT 1 FROM project_notification`)).rowCount, 1, "repeating an unchanged assignment does not notify again");
  await collab.assignDocument(project, docId, "a", ["b"], "2027-01-01");
  assert.equal((await db.pool.query(`SELECT 1 FROM project_notification`)).rowCount, 2, "a new due date does");
  await assert.rejects(collab.assignDocument(project, docId, "a", ["gone"], null), /active project members/);
  await assert.rejects(collab.assignDocument(project, docId, "a", ["c"], null).then(() => collab.assignDocument(project, "999", "a", ["c"], null)), /not found/);

  // a document attached to a comment, then deleted: the comment says so instead of linking to nothing
  const withFile = await collab.addComment(project, "a", "See the brief", [], undefined, [docId]);
  const key = await collab.deleteDocument(project, docId, "a", false);
  assert.equal(key, "k/brief");
  const shown = (await collab.listComments(project, viewer("a"))).comments.find((c) => c.id === withFile)!;
  assert.deepEqual(shown.attachments, [{ id: docId, name: null, removed: true }]);
  await assert.rejects(collab.deleteDocument(project, docId, "a", true), /not found/);
  await assert.rejects(collab.addComment(project, "a", "x", [], undefined, [docId]), /Attachment not found/);

  const other = String((await db.pool.query(`INSERT INTO project_document(project_id,uploaded_by,original_name,content_type,byte_size,object_key) VALUES($1,'a','b.txt','text/plain',5,'k/b') RETURNING id`, [project])).rows[0].id);
  await assert.rejects(collab.deleteDocument(project, other, "b", false), /can't delete/);
  assert.equal((await collab.listDocuments(project, viewer("b"))).find((d) => d.id === other)?.can_delete, false);
  assert.equal((await collab.listDocuments(project, viewer("b", true))).find((d) => d.id === other)?.can_delete, true);
  assert.equal((await collab.listDocuments(project, viewer("a"))).find((d) => d.id === other)?.can_delete, true);

  await db.pool.query(`UPDATE project SET archived=true WHERE id=$1`, [project]);
  await assert.rejects(collab.addComment(project, "a", "late", []), /archived/);
  await assert.rejects(collab.assignDocument(project, other, "a", ["b"], null), /archived/);
  await assert.rejects(collab.deleteDocument(project, other, "a", true), /archived/);
  const some = (await collab.listComments(project, viewer("a"))).comments[0];
  await assert.rejects(collab.editComment(project, some.id, "a", true, null), /archived/);
  await assert.rejects(collab.addComment("424242", "a", "nowhere", []), /not found/);
});

test("a link to a comment further back than the jump limit falls back to the newest page and says so", async () => {
  const project = await addProject(db.pool, "deep", "Deep", "Deep", [{ id: "pm", canEdit: true }]);
  await bulkComments(project, "pm", 1030);
  const oldest = String((await db.pool.query(`SELECT id FROM project_comment WHERE project_id=$1 ORDER BY created_at, id LIMIT 1`, [project])).rows[0].id);
  const jump = await collab.listComments(project, viewer("pm"), { around: oldest });
  assert.equal(jump.reached, false);
  assert.equal(jump.comments.length, 50);
  assert.equal(jump.hasMore, true);
});
