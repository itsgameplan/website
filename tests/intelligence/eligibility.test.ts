import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import { checkEligibility, defaultPreferences, gmailQuery, hasAnySource, MAX_HISTORY_DAYS, validatePreferences, type SyncPreferences } from "@/lib/intelligence/eligibility";

const NOW = new Date("2026-12-08T12:00:00Z");
const prefs = (over: Partial<SyncPreferences> = {}): SyncPreferences => ({ ...defaultPreferences(NOW), historyStartDate: "2026-11-01", ...over });
type M = Parameters<typeof checkEligibility>[0];
const msg = (over: Partial<M> = {}): M => ({
  threadId: "18c0ffee00000001", labelIds: ["INBOX"], from: { address: "pat@client.example", name: "Pat" }, to: ["pm1@gameplan.example"], cc: [],
  direction: "INBOUND", sentAt: new Date("2026-12-01T10:00:00Z"), ...over,
});

describe("checkEligibility", () => {
  test("default preferences import nothing", () => {
    const p = defaultPreferences(NOW);
    assert.equal(hasAnySource(p), false);
    assert.equal(gmailQuery(p), null);
    assert.deepEqual(checkEligibility(msg(), p), { eligible: false, reason: "no matching sync rule" });
    assert.equal(p.allowAiProcessing, false);
    assert.equal(p.allowProjectSharing, false);
    assert.equal(p.historyStartDate, "2026-11-08", "default window is 30 days");
  });

  test("each source: label, approved address, approved domain, selected thread", () => {
    assert.deepEqual(checkEligibility(msg({ labelIds: ["INBOX", "Label_42"] }), prefs({ labelIds: ["Label_42"] })), { eligible: true, reason: "selected label" });
    assert.deepEqual(checkEligibility(msg(), prefs({ approvedAddresses: ["pat@client.example"] })), { eligible: true, reason: "approved address" });
    assert.deepEqual(checkEligibility(msg({ cc: ["x@client.example"], from: { address: "y@other.example", name: "" } }), prefs({ approvedDomains: ["client.example"] })), { eligible: true, reason: "approved domain" });
    assert.deepEqual(checkEligibility(msg({ from: { address: "anyone@other.example", name: "" } }), prefs({ selectedThreadIds: ["18c0ffee00000001"] })), { eligible: true, reason: "selected thread" });
    assert.equal(checkEligibility(msg({ from: { address: "pat@sub.client.example", name: "" } }), prefs({ approvedDomains: ["client.example"] })).eligible, false, "subdomains are not implicitly approved");
  });

  test("exclusions win over approvals", () => {
    assert.equal(checkEligibility(msg(), prefs({ approvedDomains: ["client.example"], excludedAddresses: ["pat@client.example"] })).reason, "excluded sender");
    assert.equal(checkEligibility(msg(), prefs({ approvedAddresses: ["pat@client.example"], excludedDomains: ["client.example"] })).reason, "excluded sender");
    // an excluded sender even beats a hand-picked thread
    assert.equal(checkEligibility(msg(), prefs({ selectedThreadIds: ["18c0ffee00000001"], excludedDomains: ["client.example"] })).eligible, false);
    // an excluded other participant beats an approved domain, but not a hand-picked thread
    const withHr = msg({ cc: ["hr@personal.example"] });
    assert.equal(checkEligibility(withHr, prefs({ approvedDomains: ["client.example"], excludedDomains: ["personal.example"] })).reason, "excluded participant");
    assert.equal(checkEligibility(withHr, prefs({ selectedThreadIds: ["18c0ffee00000001"], excludedDomains: ["personal.example"] })).eligible, true);
    // excluded labels, including the ones that always apply
    assert.equal(checkEligibility(msg({ labelIds: ["Label_42", "Label_private"] }), prefs({ labelIds: ["Label_42"], excludedLabelIds: ["Label_private"] })).reason, "excluded label");
    for (const l of ["SPAM", "TRASH", "DRAFT", "CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL"]) {
      assert.equal(checkEligibility(msg({ labelIds: [l] }), prefs({ approvedAddresses: ["pat@client.example"], excludedLabelIds: [] })).eligible, false, l);
    }
  });

  test("bulk / automated senders are skipped unless approved by exact address", () => {
    for (const from of ["noreply@client.example", "no-reply@client.example", "newsletter@client.example", "notifications@client.example", "mailer-daemon@client.example", "do-not-reply@client.example"]) {
      assert.equal(checkEligibility(msg({ from: { address: from, name: "" } }), prefs({ approvedDomains: ["client.example"] })).reason, "bulk or automated sender", from);
    }
    assert.equal(checkEligibility(msg({ from: { address: "noreply@client.example", name: "" } }), prefs({ approvedAddresses: ["noreply@client.example"] })).eligible, true);
  });

  test("date window and direction switches", () => {
    assert.equal(checkEligibility(msg({ sentAt: new Date("2026-10-31T23:59:00Z") }), prefs({ approvedDomains: ["client.example"] })).reason, "before history start date");
    assert.equal(checkEligibility(msg({ sentAt: new Date("2026-11-01T00:00:00Z") }), prefs({ approvedDomains: ["client.example"] })).eligible, true);
    assert.equal(checkEligibility(msg({ direction: "OUTBOUND" }), prefs({ approvedDomains: ["client.example"], includeOutgoing: false })).reason, "outgoing mail not included");
    assert.equal(checkEligibility(msg(), prefs({ approvedDomains: ["client.example"], includeIncoming: false })).reason, "incoming mail not included");
    assert.equal(checkEligibility(msg({ direction: "INTERNAL" }), prefs({ approvedDomains: ["client.example"], includeIncoming: false })).eligible, false, "internal mail counts as incoming");
  });

  test("gmailQuery narrows to sources, date and excludes spam/trash/drafts/promotions", () => {
    const q = gmailQuery(prefs({ approvedDomains: ["client.example"], approvedAddresses: ["pat@other.example"] }))!;
    assert.match(q, /^after:2026\/11\/01 /);
    assert.match(q, /from:@client\.example to:@client\.example cc:@client\.example/);
    assert.match(q, /from:pat@other\.example/);
    for (const part of ["-in:spam", "-in:trash", "-in:drafts", "-category:promotions", "-category:social"]) assert.ok(q.includes(part), part);
  });
});

describe("validatePreferences", () => {
  const current = prefs();
  const bad = (input: Record<string, unknown>, re: RegExp) => assert.throws(() => validatePreferences(input, current, NOW), re);

  test("accepts, lowercases and de-duplicates", () => {
    const next = validatePreferences({ approvedDomains: ["Client.Example", "client.example "], approvedAddresses: ["Pat@Client.Example"], labelIds: ["Label_1"], selectedThreadIds: ["18C0FFEE00000001", "https://mail.google.com/mail/u/0/#inbox/FMfcgzQjhKcJKbXDjqDcXLbhvqRQQNWN"], allowAiProcessing: true, historyStartDate: "2026-06-01" }, current, NOW);
    assert.deepEqual(next.approvedDomains, ["client.example"]);
    assert.deepEqual(next.approvedAddresses, ["pat@client.example"]);
    assert.deepEqual(next.selectedThreadIds, ["18c0ffee00000001", BigInt("1883916488679749992").toString(16)], "thread ids and Gmail addresses are stored as lowercase API ids");
    assert.equal(next.allowAiProcessing, true);
    assert.equal(next.historyStartDate, "2026-06-01");
    assert.equal(current.allowAiProcessing, false, "input preferences are not mutated");
  });

  test("history window: at most 365 days back, never in the future, valid dates only", () => {
    const earliest = new Date(NOW.getTime() - MAX_HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);
    assert.equal(validatePreferences({ historyStartDate: earliest }, current, NOW).historyStartDate, earliest);
    const tooOld = new Date(NOW.getTime() - (MAX_HISTORY_DAYS + 1) * 86_400_000).toISOString().slice(0, 10);
    bad({ historyStartDate: tooOld }, /at most 365 days/);
    bad({ historyStartDate: "2026-12-09" }, /future/);
    bad({ historyStartDate: "12/01/2026" }, /YYYY-MM-DD/);
    bad({ historyStartDate: 20261201 }, /YYYY-MM-DD/);
  });

  test("rejects malformed entries, oversize lists, non-boolean switches and turning off both directions", () => {
    bad({ approvedAddresses: ["not an email"] }, /Invalid entry/);
    bad({ approvedDomains: ["client"] }, /Invalid entry/);
    bad({ approvedDomains: ["-bad-.example"] }, /Invalid entry/);
    bad({ excludedDomains: [42] }, /Invalid entry: \(empty\)/);
    bad({ selectedThreadIds: ["xyz"] }, /Invalid entry/);
    bad({ labelIds: "Label_1" }, /Too many entries|maximum/);
    bad({ labelIds: Array.from({ length: 51 }, (_, i) => `L${i}`) }, /maximum 50/);
    bad({ allowAiProcessing: "yes" }, /true or false/);
    bad({ includeIncoming: false, includeOutgoing: false }, /Include incoming mail, outgoing mail, or both/);
    assert.deepEqual(validatePreferences({ approvedDomains: null }, current, NOW).approvedDomains, []);
  });
});
