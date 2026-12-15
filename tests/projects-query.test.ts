import { strict as assert } from "node:assert";
import { test } from "node:test";
import { NO_PROJECT_FILTERS, hasProjectFilters, isGroupedView, lastPage, parseProjectsQuery, projectsApiQuery, projectsUrlParams } from "@/lib/admin-queries";

test("deep links parse into filters and invalid values fall back", () => {
  assert.equal(parseProjectsQuery({ status: "ACTIVE" }).status, "ACTIVE");
  assert.equal(parseProjectsQuery({ overdue: "1" }).overdue, true);
  const bad = parseProjectsQuery({ status: "NOPE", sort: "x", dueFrom: "yesterday", folder: "abc", page: "-3", view: "grid", overdue: "yes" });
  assert.deepEqual(bad, NO_PROJECT_FILTERS);
  assert.equal(parseProjectsQuery({ status: ["COMPLETED", "ACTIVE"] }).status, "COMPLETED");
  assert.equal(parseProjectsQuery({ page: "3", sort: "due", view: "list", folder: "none" }).page, 3);
});

test("filters round-trip through the address and a default view has a clean address", () => {
  assert.deepEqual(Object.values(projectsUrlParams(NO_PROJECT_FILTERS)).filter(Boolean), []);
  const filters = parseProjectsQuery({ search: "acme", status: "ACTIVE", sort: "due", overdue: "1", page: "2", view: "list", folder: "7", memberId: "u1", dueFrom: "2027-01-01", dueTo: "2027-02-01" });
  const params = projectsUrlParams(filters);
  assert.deepEqual(parseProjectsQuery(Object.fromEntries(Object.entries(params).filter(([, v]) => v) as [string, string][])), filters);
});

test("the overdue filter reaches the API, narrows the list and turns folder grouping off", () => {
  const overdue = parseProjectsQuery({ overdue: "1" });
  assert.equal(projectsApiQuery(overdue, false).get("overdue"), "1");
  assert.equal(projectsApiQuery(NO_PROJECT_FILTERS, false).has("overdue"), false);
  assert.equal(hasProjectFilters(overdue), true);
  assert.equal(isGroupedView(NO_PROJECT_FILTERS, true), true);
  assert.equal(isGroupedView(overdue, true), false);
  assert.equal(isGroupedView({ ...NO_PROJECT_FILTERS, folder: "3" }, true), false);
  assert.equal(projectsApiQuery(NO_PROJECT_FILTERS, true).get("folder"), "none");
});

test("the last page is at least 1 so a page beyond the end can recover", () => {
  assert.equal(lastPage(0), 1);
  assert.equal(lastPage(21), 2);
  assert.equal(lastPage(40), 2);
});
