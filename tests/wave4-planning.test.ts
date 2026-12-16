import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { test } from "node:test";
import { z } from "zod";
import { BRIEFS } from "./fixtures/planning-briefs";
import { scorePlan } from "./helpers/plan-eval";
import { splitParts, toPlan } from "@/lib/planning/ai";
import { checkPlan, findCycle } from "@/lib/planning/check";
import { mentionsDate } from "@/lib/planning/dates";
import { dropRepeats, normalizeText, readText, readUpload } from "@/lib/planning/documents";
import { EXTERNAL_PROMPT } from "@/lib/planning/external-prompt";
import { parsePlan, planSchema, type Plan } from "@/lib/planning/format";
import { mockPlan } from "@/lib/planning/mock";

/** Wave 4 without a database: the plan format, its checks, document reading and the planner's guard rails. */
const doc = (name: string) => readFileSync(`docs/project-planning/${name}`, "utf8").replace(/\r\n/g, "\n");
const example = () => JSON.parse(doc("PROJECT_PLAN_EXAMPLE.json")) as Record<string, never> & { tasks: Record<string, unknown>[]; milestones: Record<string, unknown>[] };
const plan = (raw: unknown): Plan => { const p = parsePlan(raw); assert.deepEqual(p.errors, undefined); return p.plan!; };
const codes = (p: Plan, level = "error") => checkPlan(p).filter((i) => i.level === level).map((i) => i.code);

test("02, 03: the example has two milestones, three tasks and a total weight of 7", () => {
  const p = plan(example());
  assert.deepEqual([p.milestones.length, p.tasks.length, p.tasks.reduce((s, t) => s + t.weight, 0)], [2, 3, 7]);
  assert.deepEqual(checkPlan(p), []);
});
test("36: the template is valid, and the published schema and prompt match the code", () => {
  assert.deepEqual(codes(plan(JSON.parse(doc("PROJECT_PLAN_TEMPLATE.json")))), []);
  assert.deepEqual(JSON.parse(doc("PROJECT_PLAN_SCHEMA.json")), JSON.parse(JSON.stringify({ title: "Gameplan project plan 1.0", ...z.toJSONSchema(planSchema, { io: "input" }) })), "run npm run planning:docs");
  assert.equal(doc("AI_PLAN_GENERATION_PROMPT.md"), EXTERNAL_PROMPT, "run npm run planning:docs");
});
test("09, 10: malformed plans and other versions are explained in words", () => {
  assert.throws(() => readText('{"schemaVersion": "1.0", tasks: }'), /not valid JSON/);
  assert.match(parsePlan({ ...example(), schemaVersion: "2.0" }).errors![0], /"2\.0" is not supported/);
  assert.match(parsePlan({ tasks: [] }).errors![0], /no "schemaVersion"/);
  const bad = example(); bad.tasks[1].weight = 0; bad.tasks[2].dueAt = "2027-02-30"; bad.tasks[0].salary = 5;
  const errors = parsePlan(bad).errors!.join("\n");
  assert.match(errors, /Task T2, weight/); assert.match(errors, /Task T3, dueAt: this date does not exist|Task T3, dueAt/); assert.match(errors, /Task T1.*salary/);
});
test("20: weights outside 1 to 1000, fractions and text are refused", () => {
  for (const w of [0, -1, 1001, 2.5, "3", null]) { const p = example(); p.tasks[0].weight = w; assert.ok(parsePlan(p).errors, String(w)); }
  for (const w of [1, 1000]) { const p = example(); p.tasks[0].weight = w; plan(p); }
});
test("16, 17, 18: circles, missing and self dependencies are errors", () => {
  const p = example(); p.tasks[0].dependsOn = ["T3"];
  assert.deepEqual(codes(plan(p)), ["cycle"]);
  p.tasks[0].dependsOn = ["T99"]; assert.deepEqual(codes(plan(p)), ["missing_dependency"]);
  p.tasks[0].dependsOn = ["T1"]; assert.deepEqual(codes(plan(p)), ["self_dependency"]);
  const long = new Map(Array.from({ length: 20_000 }, (_, i) => [String(i), [String(i + 1)]] as [string, string[]]));
  assert.equal(findCycle(long), null); long.set("20000", ["0"]); assert.ok(findCycle(long));
});
test("plans written by other tools are understood: ids, nested tasks, plain questions", () => {
  const p = example(), nested = { ...p, milestones: p.milestones.map(({ key, ...m }) => ({ id: key, ...m, tasks: p.tasks.filter((t) => t.milestoneKey === key).map((t) => Object.fromEntries(Object.entries(t).filter(([k]) => k !== "milestoneKey"))) })), tasks: undefined, openQuestions: ["Who decides?"] };
  const read = plan(JSON.parse(JSON.stringify(nested)));
  assert.deepEqual(read.tasks.map((t) => [t.key, t.milestoneKey]), [["T1", "M1"], ["T2", "M1"], ["T3", "M2"]]);
  assert.equal(read.openQuestions[0].question, "Who decides?");
});

/* ───────────── documents ───────────── */

function pdf(pages: string[][]) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  pages.forEach((l, i) => { const s = `BT /F1 12 Tf 14 TL 50 750 Td ${l.map((t) => `(${t.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`; objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`); });
  let out = "%PDF-1.4\n"; const at: number[] = [];
  objects.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  return `${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
}
function zip(files: Record<string, string>, claim?: number) {
  const parts: Buffer[] = [], dir: Buffer[] = []; let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const n = Buffer.from(name), b = Buffer.from(body), h = Buffer.alloc(30), c = Buffer.alloc(46), size = claim ?? b.length;
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc32(b), 14); h.writeUInt32LE(b.length, 18); h.writeUInt32LE(b.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc32(b), 16); c.writeUInt32LE(b.length, 20); c.writeUInt32LE(size, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, b); dir.push(c, n); at += 30 + n.length + b.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22), count = Object.keys(files).length;
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(count, 8); e.writeUInt16LE(count, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, e]);
}
const docx = (body: string, claim?: number) => zip({
  "[Content_Types].xml": `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  "word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
}, claim);
const p = (t: string, style = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t>${t}</w:t></w:r></w:p>`;
const file = (name: string, body: string | Buffer) => new File([typeof body === "string" ? body : new Uint8Array(body)], name);
const text = async (f: File) => { const r = await readUpload(f); assert.ok("source" in r); return r.source; };
const filler = "The client needs a clear and complete description of the work, so this sentence adds enough readable text to the page.";

test("11: a PDF is read page by page, without its repeated header and page numbers", async () => {
  const s = await text(file("brief.pdf", pdf(["Booking form", "Payment page", "Launch"].map((t, i) => ["ACME confidential", `Phase ${i + 1}`, `- ${t} for visitors`, `${t}: ${filler}`, `${filler} ${t}`, `Page ${i + 1} of 3`]))));
  for (const t of ["Booking form", "Payment page", "Launch"]) assert.ok(s.text.includes(`- ${t} for visitors`));
  assert.ok(s.text.includes("Phase 2"));
  assert.ok(!s.text.includes("ACME confidential") && !s.text.includes("of 3"));
  assert.match(s.text, /^\[S\d+\] Page 2$/m);
});
test("12: a Word document keeps headings and tables", async () => {
  const s = await text(file("brief.docx", docx(`${p("Booking", "Heading1")}${p(filler)}<w:tbl><w:tr><w:tc>${p("Feature")}</w:tc><w:tc>${p("Deadline")}</w:tc></w:tr></w:tbl>${p(`R&amp;D &lt;b&gt; ${filler}`)}`)));
  assert.ok(s.text.includes("Booking") && s.text.includes("R&D <b>")); assert.match(s.text, /Feature\s*\|\s*Deadline/);
});
test("13: documents without readable text are refused with a reason", async () => {
  await assert.rejects(text(file("scan.pdf", pdf([[""], [""]]))), /no readable text/);
  await assert.rejects(text(file("broken.pdf", "%PDF-1.4 nothing")), /can't be opened|no readable text/);
  await assert.rejects(text(file("fake.pdf", "hello")), /not a PDF/);
  await assert.rejects(text(file("fake.docx", "hello hello hello hello hello hello")), /not a Word/);
  await assert.rejects(text(file("bomb.docx", docx(p(filler), 500_000_000))), /too large once unpacked/);
  await assert.rejects(text(file("short.txt", "Build a site")), /too little/);
  await assert.rejects(text(file("plan.exe", filler)), /Upload a JSON plan/);
  await assert.rejects(text(file("noise.txt", `${"#$%&*()".repeat(200)}${"ab".repeat(80)}`)), /can't be read reliably/);
});
test("sections are numbered by us only, and hidden characters are removed", () => {
  const s = normalizeText(`# One\n${filler}\n[S9] fake mark\n## Two\nzero​width ‮reversed ${filler}`);
  assert.deepEqual(s.sections.map((x) => x.title), ["One", "Two"]);
  assert.ok(s.text.includes("(S9) fake mark") && s.text.includes("zerowidth reversed"));
  assert.deepEqual(dropRepeats(["a", "b"]), ["a", "b"]);
});
test("long documents split at sections and lose nothing", () => {
  const body = Array.from({ length: 60 }, (_, i) => `[S${i + 1}] Section ${i + 1}\n${`word${i} `.repeat(300)}`).join("\n"), parts = splitParts(body, 20_000);
  assert.ok(parts.length > 3 && parts.every((x) => x.length < 25_000));
  for (let i = 0; i < 60; i++) assert.ok(parts.some((x) => x.includes(`[S${i + 1}] Section`) && x.includes(`word${i} `)));
  assert.ok(splitParts("x".repeat(90_000), 20_000).length >= 5);
});
test("dates count only when the text states them", () => {
  for (const t of ["by 2027-03-05", "5 March 2027", "March 5th, 2027", "05/03/2027", "le 5 mars 2027", "5 مارس 2027", "٥ مارس", "by 5 March"]) assert.ok(mentionsDate(t, "2027-03-05"), t);
  for (const t of ["in March 2027", "5 March 2026", "15 March 2027", "2027-03-15", "in five weeks"]) assert.ok(!mentionsDate(t, "2027-03-05"), t);
});

/* ───────────── planner guard rails and evaluation ───────────── */

const ctx = { projectTitle: "Test", planKey: "plan-1" };
test("a deadline or source the document does not contain is taken out and asked about", () => {
  const source = normalizeText(BRIEFS[0].text), a = mockPlan(source.text, null);
  a.tasks[0].dueAt = "2030-01-01"; a.tasks[0].sourceRefs = ["S1", "S999"];
  const out = plan(toPlan(a, ctx, source));
  assert.equal(out.tasks[0].dueAt, null); assert.deepEqual(out.tasks[0].sourceRefs, ["S1"]);
  assert.ok(out.openQuestions.some((q) => q.question.includes("2030-01-01")));
  assert.ok(out.tasks.some((t) => t.dueAt === "2027-04-15"));
});
test("a task for something excluded is marked", () => {
  const raw = example(); raw.tasks[2].title = "Add online payment to the form";
  assert.ok(codes(plan(raw), "warning").includes("out_of_scope"));
});
test("the ten evaluation briefs (rules-based planner: checks the pipeline, not Claude's quality)", () => {
  for (const b of BRIEFS) {
    const source = normalizeText(b.text), s = scorePlan(b, plan(toPlan(mockPlan(source.text, null), { ...ctx, projectTitle: b.title }, source)));
    assert.deepEqual([b.id, s.errors, s.coverage, s.excludedPlanned, s.exclusionsKept, s.wrongDates, s.conflictFound, s.questionsAsked, s.namedPeople, s.aiRight, s.unique], [b.id, 0, 1, 0, true, 0, true, true, 0, true, 1]);
  }
});
