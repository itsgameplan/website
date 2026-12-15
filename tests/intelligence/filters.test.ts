import { strict as assert } from "node:assert";
import { test } from "node:test";
import { nextUrl } from "@/components/admin/url-state";
import { filterChange, readFilters, tabChange } from "@/components/admin/intelligence/filters";

/** GP-W1-070: the Intelligence page reads everything from its URL, so refresh, Back and links restore it. */
const read = (url: string) => readFilters(new URL(url, "https://admin.example").searchParams);
const go = (url: string, changes: Record<string, string | number | null | undefined>) => nextUrl(`https://admin.example${url}`, changes);

test("a tab change keeps the project and type filters and starts at page 1", () => {
  const start = "/admin/intelligence?tab=pending&project=12&type=CREATE_TASK&page=3";
  const risks = go(start, tabChange("risks"));
  assert.deepEqual(read(risks), { tab: "risks", projectId: "12", type: "CREATE_TASK", status: "", show: "NEEDS", page: 1 });
  const overview = go(risks, tabChange("overview"));
  assert.equal(new URL(overview, "https://admin.example").searchParams.has("tab"), false);
  assert.equal(read(go(overview, tabChange("pending"))).projectId, "12", "still there after a tab without filters");
  assert.deepEqual([read(start).page, read(start).tab], [3, "pending"], "Back returns to the same page of the list");
});

test("a filter change goes back to page 1; clearing removes the parameters", () => {
  const url = go("/admin/intelligence?tab=risks&page=4", filterChange({ project: "7", status: "APPLIED" }));
  assert.deepEqual([read(url).projectId, read(url).status, read(url).page], ["7", "APPLIED", 1]);
  assert.equal(go(url, filterChange({ project: "", type: "", status: "" })), "/admin/intelligence?tab=risks");
});

test("existing links work; the status filter doesn't apply to Pending", () => {
  assert.deepEqual([read("/admin/intelligence?tab=pending&project=9").tab, read("/admin/intelligence?tab=pending&project=9").projectId], ["pending", "9"]);
  for (const tab of ["risks", "follow_ups", "unassigned"]) assert.equal(read(`/admin/intelligence?tab=${tab}`).tab, tab);
  assert.equal(read("/admin/intelligence?tab=pending&status=APPLIED").status, "");
});

test("invalid values fall back to the defaults", () => {
  assert.deepEqual(read("/admin/intelligence?tab=nope&project=1;drop&type=X&status=Y&show=Z&page=-2"), { tab: "overview", projectId: "", type: "", status: "", show: "NEEDS", page: 1 });
  assert.equal(read("/admin/intelligence?project=0&page=1e9").page, 1);
});
