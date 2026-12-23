import assert from "node:assert/strict";
import { test } from "node:test";
import { cronProblem, matchesCron } from "../services/cron.mjs";

const at = (text) => new Date(text);

test("schedules run when they say", () => {
  // 2 March 2026 is a Monday.
  for (const [cron, date, runs] of [
    ["0 9 * * *", "2026-03-02T09:00:00", true],
    ["0 9 * * *", "2026-03-02T09:01:00", false],
    ["0 9 * * 1-5", "2026-03-01T09:00:00", false],
    ["0 9 * * MON-FRI", "2026-03-02T09:00:00", true],
    ["0 9 * mar,apr *", "2026-03-02T09:00:00", true],
    ["0 9 * jan *", "2026-03-02T09:00:00", false],
    ["0 9 * * 7", "2026-03-01T09:00:00", true],
    ["0 9 * * 0", "2026-03-01T09:00:00", true],
    ["0 9 * * fri-7", "2026-03-01T09:00:00", true],
    ["5/20 * * * *", "2026-03-02T09:45:00", true],
    ["5/20 * * * *", "2026-03-02T09:20:00", false],
    ["0-30/15 9 * * *", "2026-03-02T09:15:00", true],
    ["0 0 */2 * *", "2026-03-01T00:00:00", true],
    ["0 0 */2 * *", "2026-03-02T00:00:00", false],
    ["0 9 29 2 *", "2028-02-29T09:00:00", true],
    ["Weekdays 8:00 am", "2026-03-02T08:00:00", false],
  ])
    assert.equal(matchesCron(cron, at(date)), runs, `${cron} at ${date}`);
});

test("one from before HQ checked them runs as it did, but is not accepted", () => {
  for (const [cron, date, runs] of [
    ["0 8-24 * * *", "2026-03-02T23:00:00", true],
    ["0 8-24 * * *", "2026-03-02T00:00:00", false],
    ["0 9 * * 1-5,", "2026-03-02T09:00:00", true],
    ["0 9 * * 1-5,", "2026-03-01T09:00:00", false],
    ["0 9,24 * * *", "2026-03-02T09:00:00", true],
    ["*/120 * * * *", "2026-03-02T09:00:00", true],
    ["*/120 * * * *", "2026-03-02T09:30:00", false],
    ["0 9 1-32 * *", "2026-03-31T09:00:00", true],
    ["*/0 * * * *", "2026-03-02T09:00:00", false],
    ["*/1e-9 * * * *", "2026-03-02T09:00:00", false],
    ["x * * * *", "2026-03-02T09:00:00", false],
  ]) {
    assert.equal(matchesCron(cron, at(date)), runs, `${cron} at ${date}`);
    assert.ok(cronProblem(cron), cron);
  }
});

test("one that cannot run says what is wrong", () => {
  assert.equal(cronProblem("*/15 8-18 * * mon-fri"), null);
  for (const [cron, why] of [
    ["0 9 * *", /five fields/],
    ["0 25 * * *", /"25" cannot be the hour/],
    ["60 9 * * *", /minute/],
    ["0 9 30 2 *", /never run/],
    ["0 9 31 4,6 *", /never run/],
    ["0 9 * * someday", /day of the week/],
    ["*/0 * * * *", /minute/],
    ["5-1 * * * *", /minute/],
    ["1-2-3 * * * *", /minute/],
    ["1,,2 * * * *", /minute/],
    ["", /five fields/],
    [undefined, /five fields/],
  ])
    assert.match(cronProblem(cron), why, cron);
});
