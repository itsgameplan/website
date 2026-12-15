import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addDays, adminToday, daysBetween, daysUntil, dayInZone, formatDate } from "@/lib/format";

test("today is the calendar day in the workspace zone (Cairo), winter and summer, not UTC", () => {
  assert.equal(adminToday(new Date("2026-01-14T21:59:00Z")), "2026-01-14"); // 23:59 in winter (UTC+2)
  assert.equal(adminToday(new Date("2026-01-14T22:00:00Z")), "2026-01-15"); // midnight in winter
  assert.equal(adminToday(new Date("2026-07-14T20:59:00Z")), "2026-07-14"); // 23:59 in summer (UTC+3)
  assert.equal(adminToday(new Date("2026-07-14T21:00:00Z")), "2026-07-15");
  assert.equal(dayInZone(new Date("2026-07-14T21:00:00Z"), "UTC"), "2026-07-14");
  assert.equal(dayInZone(new Date("2026-12-31T23:30:00Z"), "Pacific/Auckland"), "2027-01-01");
});

test("day arithmetic works on calendar days across month, year and leap boundaries", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2024-03-01", -1), "2024-02-29");
  assert.equal(daysBetween("2026-02-28", "2026-03-01"), 1);
  assert.equal(daysBetween("2026-06-10", "2026-06-01"), -9);
  assert.equal(daysBetween("2026-06-10", "2026-06-10T00:00:00.000Z"), 0);
});

test("days until a DATE value, or a moment, is counted on the workspace calendar", () => {
  const now = new Date("2026-06-10T10:00:00Z"); // 13:00 on 10 June in Cairo
  assert.equal(daysUntil("2026-06-12", now), 2);
  assert.equal(daysUntil("2026-06-12T00:00:00.000Z", now), 2); // a DATE that came through a Date at UTC midnight
  assert.equal(daysUntil("2026-06-10", now), 0);
  assert.equal(daysUntil("2026-06-09", now), -1);
  assert.equal(daysUntil("2026-06-11T22:30:00Z", now), 2); // 01:30 on 12 June in Cairo (UTC alone would say tomorrow)
  const lateNight = new Date("2026-06-10T21:30:00Z"); // already 11 June in Cairo
  assert.equal(daysUntil("2026-06-11", lateNight), 0);
});

test("a DATE value prints as its own day whatever the zone", () => {
  assert.equal(formatDate("2026-06-12"), "12 Jun 2026");
  assert.equal(formatDate("2026-06-12T00:00:00.000Z"), "12 Jun 2026");
  assert.equal(formatDate(null), "—");
});
