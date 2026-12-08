import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import { mentions, scoreThread, type ProjectFacts, type ProjectRule, type ThreadFacts } from "@/lib/intelligence/matching";
import { MATCH_THRESHOLDS } from "@/lib/intelligence/types";

const thread = (over: Partial<ThreadFacts> = {}): ThreadFacts => ({
  gmailThreadId: "18c0ffee00000001", subject: "Hello", text: "Some text.", participants: ["pat@client.example", "pm1@gameplan.example"], labelIds: ["INBOX"],
  ownerUserId: "pm1", ownerAddresses: ["pm1@gameplan.example"], ownerAllowsSharing: false, internalDomains: ["gameplan.example"], ...over,
});
const project = (id: string, over: Partial<ProjectFacts> = {}): ProjectFacts => ({
  id, slug: `proj-${id}`, title: `Zeta Project ${id}`, clientName: "Client", contactAddresses: [], contactDomains: [], rules: [], taskTitles: [], memberIds: [], existingLink: null, ...over,
});
const rule = (kind: string, value: string, autoShare = false, ownerUserId: string | null = null): ProjectRule => ({ kind, value, autoShare, ownerUserId });
const top = (r: ReturnType<typeof scoreThread>, id: string) => r.candidates.find((c) => c.projectId === id);

test("thresholds default to 90 (auto) and 65 (confirm)", () => {
  assert.deepEqual(MATCH_THRESHOLDS, { auto: 90, suggest: 65 });
});

describe("each signal on its own", () => {
  const cases: [string, Partial<ThreadFacts>, Partial<ProjectFacts>, number, boolean][] = [
    ["confirmed link", {}, { existingLink: "CONFIRMED" }, 100, true],
    ["thread rule", {}, { rules: [rule("THREAD", "18c0ffee00000001")] }, 100, true],
    ["project reference (slug)", { text: "Re: ref acme-web-2026 status" }, { slug: "acme-web-2026" }, 96, true],
    ["reference rule", { subject: "PO-77812 kickoff" }, { rules: [rule("REFERENCE", "PO-77812")] }, 96, true],
    ["label rule", { labelIds: ["Label_9"] }, { rules: [rule("LABEL", "Label_9")] }, 93, true],
    ["confirmed contact", {}, { contactAddresses: ["Pat@Client.Example"] }, 88, true],
    ["unique client domain", {}, { contactDomains: ["client.example"] }, 78, true],
    ["name in subject", { subject: "Orion Portal feedback" }, { title: "Orion Portal" }, 70, false],
    ["name in body", { text: "about the orion portal launch" }, { title: "Orion Portal" }, 62, false],
    ["alias", { text: "the bluebird rebrand is late" }, { rules: [rule("ALIAS", "bluebird")] }, 64, false],
    ["task title", { text: "Can you send the Homepage hero illustrations soon" }, { taskTitles: ["Homepage hero illustrations"] }, 58, false],
    ["keyword", { text: "the kiosk firmware crashed" }, { rules: [rule("KEYWORD", "kiosk firmware")] }, 56, false],
  ];
  for (const [name, t, p, score, deterministic] of cases) {
    test(`${name} → ${score}`, () => {
      const r = scoreThread(thread(t), [project("1", p)]);
      const c = top(r, "1");
      assert.ok(c, "candidate expected");
      assert.equal(c.score, score);
      assert.equal(c.deterministic, deterministic);
      assert.equal(r.action, score >= 65 ? "CONFIRM" : "UNASSIGNED");
    });
  }

  test("AI semantic hint alone is capped below the confirmation threshold, even with membership", () => {
    const r = scoreThread(thread(), [project("1", { memberIds: ["pm1"] })], [], [{ projectId: "1", confidence: 1, reason: "talks about a website" }]);
    assert.equal(top(r, "1")!.score, 64);
    assert.equal(r.action, "UNASSIGNED");
    const r2 = scoreThread(thread(), [project("1")], [], [{ projectId: "1", confidence: 5, reason: "overconfident" }]);
    assert.equal(top(r2, "1")!.score, 60);
  });

  test("being a project member never matches on its own", () => {
    const r = scoreThread(thread(), [project("1", { memberIds: ["pm1"] })]);
    assert.equal(r.candidates.length, 0);
    assert.deepEqual(r.reasons, ["no project signals"]);
  });
});

describe("combination, priority and thresholds", () => {
  test("strongest signal wins; each extra distinct signal adds 4; membership adds 4; capped at 100", () => {
    const r = scoreThread(thread({ subject: "Orion Portal feedback" }), [project("1", { title: "Orion Portal", contactDomains: ["client.example"], memberIds: ["pm1"] })]);
    assert.equal(top(r, "1")!.score, 78 + 4 + 4);
    const capped = scoreThread(thread({ subject: "Orion Portal acme-web-2026" }), [project("1", { slug: "acme-web-2026", title: "Orion Portal", existingLink: "CONFIRMED", contactAddresses: ["pat@client.example"], memberIds: ["pm1"] })]);
    assert.equal(top(capped, "1")!.score, 100);
  });

  test("exactly 65 is offered for confirmation; 64 stays unassigned", () => {
    // shared domain 52 + keyword 56 + semantic round(conf*60): top signal + 4 per extra distinct kind
    const projects = [project("1", { contactDomains: ["client.example"], rules: [rule("KEYWORD", "kiosk firmware")] }), project("2", { contactDomains: ["client.example"] })];
    const t = thread({ text: "the kiosk firmware crashed again" });
    const at = scoreThread(t, projects, [], [{ projectId: "1", confidence: 0.95, reason: "kiosk" }]);
    assert.equal(top(at, "1")!.score, 65);
    assert.equal(at.action, "CONFIRM");
    const below = scoreThread(t, projects, [], [{ projectId: "1", confidence: 0.93, reason: "kiosk" }]);
    assert.equal(top(below, "1")!.score, 64);
    assert.equal(below.action, "UNASSIGNED");
    assert.match(below.reasons[0], /below 65/);
  });

  test("auto-assign needs ≥90 AND deterministic evidence AND an auto-share rule AND the owner's sharing opt-in", () => {
    const p = project("1", { rules: [rule("REFERENCE", "PO-77812", true, "pm1")] });
    const t = thread({ subject: "PO-77812 kickoff" });
    assert.deepEqual(scoreThread({ ...t, ownerAllowsSharing: true }, [p]).autoAssign, ["1"]);
    assert.equal(scoreThread({ ...t, ownerAllowsSharing: true }, [p]).action, "AUTO_ASSIGN");
    assert.deepEqual(scoreThread({ ...t, ownerAllowsSharing: false }, [p]).autoAssign, [], "owner has not opted in");
    const noAutoShare = project("1", { rules: [rule("REFERENCE", "PO-77812", false, "pm1")], contactAddresses: ["pat@client.example"] });
    const r = scoreThread({ ...t, ownerAllowsSharing: true }, [noAutoShare]);
    assert.ok(top(r, "1")!.score >= 90);
    assert.deepEqual(r.autoAssign, [], "high score without a sharing rule only asks for confirmation");
    assert.equal(r.action, "CONFIRM");
    // an auto-share label but only non-deterministic evidence above 90 is impossible; a semantic hint never auto-assigns
    const sem = scoreThread({ ...thread(), ownerAllowsSharing: true }, [project("1", { rules: [rule("LABEL", "Label_x", true, "pm1")] })], [], [{ projectId: "1", confidence: 1, reason: "x" }]);
    assert.deepEqual(sem.autoAssign, []);
  });

  test("another member's personal rules are ignored", () => {
    const r = scoreThread(thread({ subject: "PO-77812 kickoff" }), [project("1", { rules: [rule("REFERENCE", "PO-77812", true, "someone-else")] })]);
    assert.equal(r.candidates.length, 0);
  });
});

describe("ambiguity and multiple projects", () => {
  test("two projects with similar non-deterministic evidence are ambiguous: confirm, never auto-assign", () => {
    const r = scoreThread(thread({ subject: "Orion Portal and Orion Portal App" }), [project("1", { title: "Orion Portal" }), project("2", { title: "Orion Portal App" })]);
    assert.equal(r.ambiguous, true);
    assert.equal(r.action, "CONFIRM");
    assert.match(r.reasons[0], /several projects/);
  });

  test("a domain shared by several projects is weak evidence (52, below threshold)", () => {
    const r = scoreThread(thread(), [project("1", { contactDomains: ["client.example"] }), project("2", { contactDomains: ["client.example"] })]);
    assert.deepEqual(r.candidates.map((c) => c.score), [52, 52]);
    assert.equal(r.action, "UNASSIGNED");
    const contact = scoreThread(thread(), [project("1", { contactAddresses: ["pat@client.example"] }), project("2", { contactAddresses: ["pat@client.example"] })]);
    assert.deepEqual(contact.candidates.map((c) => c.signals[0].kind), ["SHARED_CONTACT", "SHARED_CONTACT"]);
    assert.equal(contact.ambiguous, true);
  });

  test("multi-project thread with deterministic evidence for both: both offered, not ambiguous; both auto-assigned with rules", () => {
    const p1 = project("1", { rules: [rule("REFERENCE", "PO-11111", true, "pm1")] });
    const p2 = project("2", { rules: [rule("REFERENCE", "PO-22222", true, "pm1")] });
    const r = scoreThread(thread({ subject: "PO-11111 and PO-22222 invoices", ownerAllowsSharing: true }), [p1, p2]);
    assert.equal(r.ambiguous, false);
    assert.deepEqual(r.autoAssign.sort(), ["1", "2"]);
    const mixed = scoreThread(thread({ subject: "PO-11111 update" }), [p1, project("2", { contactAddresses: ["pat@client.example"] })]);
    assert.equal(mixed.ambiguous, false);
    assert.deepEqual(mixed.candidates.map((c) => [c.projectId, c.score]), [["1", 96], ["2", 88]]);
  });

  test("clear winner over a weak second is not ambiguous", () => {
    const r = scoreThread(thread({ subject: "PO-11111 Orion Portal" }), [project("1", { rules: [rule("REFERENCE", "PO-11111")] }), project("2", { title: "Orion Portal" })]);
    assert.equal(r.ambiguous, false);
    assert.equal(r.candidates[0].projectId, "1");
  });
});

describe("manual corrections and exclusions win", () => {
  test("a rejected link removes the project whatever the evidence", () => {
    const r = scoreThread(thread({ subject: "PO-77812" }), [project("1", { existingLink: "REJECTED", rules: [rule("REFERENCE", "PO-77812")], contactAddresses: ["pat@client.example"] })]);
    assert.equal(r.candidates.length, 0);
    assert.equal(r.action, "UNASSIGNED");
  });

  test("ignore rules (thread, address, domain) override every signal", () => {
    const strong = [project("1", { existingLink: "CONFIRMED", contactAddresses: ["pat@client.example"] })];
    assert.equal(scoreThread(thread(), strong, [rule("IGNORE_THREAD", "18c0ffee00000001")]).action, "IGNORE");
    assert.equal(scoreThread(thread(), strong, [rule("IGNORE_ADDRESS", "Pat@Client.Example")]).action, "IGNORE");
    assert.equal(scoreThread(thread(), strong, [rule("IGNORE_DOMAIN", "client.example")]).action, "IGNORE");
    // an ignore rule only applies when every external participant is covered
    const mixed = thread({ participants: ["pat@client.example", "lee@partner.example", "pm1@gameplan.example"] });
    assert.notEqual(scoreThread(mixed, strong, [rule("IGNORE_DOMAIN", "client.example")]).action, "IGNORE");
    // internal-only threads have no external participant to ignore
    assert.notEqual(scoreThread(thread({ participants: ["pm1@gameplan.example", "dev@gameplan.example"] }), strong, [rule("IGNORE_DOMAIN", "gameplan.example")]).action, "IGNORE");
  });

  test("free-mail domains never count as client domains; own and internal addresses never count as contacts", () => {
    const r = scoreThread(thread({ participants: ["someone@gmail.com", "pm1@gameplan.example"] }), [project("1", { contactDomains: ["gmail.com"] })]);
    assert.equal(r.candidates.length, 0);
    const own = scoreThread(thread({ participants: ["pm1@gameplan.example", "dev@gameplan.example"] }), [project("1", { contactAddresses: ["pm1@gameplan.example", "dev@gameplan.example"], contactDomains: ["gameplan.example"] })]);
    assert.equal(own.candidates.length, 0);
  });
});

describe("mentions()", () => {
  test("whole words, case/diacritic-insensitive; short or generic phrases never match", () => {
    assert.equal(mentions("Re: Café Lumière menu", "cafe lumiere"), true);
    assert.equal(mentions("the orionportal", "orion"), false);
    assert.equal(mentions("Orion's launch", "orion"), true);
    assert.equal(mentions("Website update", "website"), false);
    assert.equal(mentions("the app", "app"), false);
    assert.equal(mentions("abc", "abc"), false);
    assert.equal(mentions("price (USD) list", "(usd)"), true, "regex characters are escaped");
  });
});
