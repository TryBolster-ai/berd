import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createRequests, evaluatePreflight } from "../requests/index.mjs";

function makeDb() {
  const sqlite = new DatabaseSync(":memory:");
  return {
    async exec(sql) {
      sqlite.exec(sql);
    },
    async all(sql, params = []) {
      return sqlite.prepare(sql).all(...params);
    },
    async get(sql, params = []) {
      return sqlite.prepare(sql).get(...params);
    },
    async run(sql, params = []) {
      return sqlite.prepare(sql).run(...params);
    },
  };
}

describe("requests service", () => {
  it("scores clarity and flags likely duplicates during preflight", () => {
    const existing = [
      {
        id: "req-1",
        title: "Split view focus jumps when switching browser tabs",
        restated: "Switching tabs in split view steals focus",
        rawReport: "",
        status: "ready",
      },
    ];
    const res = evaluatePreflight({
      notes: "split view focus jumps when switching tabs",
      hasVideo: false,
      hasLogRocket: false,
      existing,
    });
    assert.ok(res.clarityScore < 80);
    assert.ok(res.missing.length >= 1);
    assert.equal(res.duplicates.length, 1);
    assert.equal(res.duplicates[0].id, "req-1");
  });

  it("creates requests, auto-asks when clarity is low, and merges +1 duplicates with customers", async () => {
    const reqs = createRequests({ db: makeDb() });
    await reqs.ensureSchema();

    const created = await reqs.createRequest(
      {
        kind: "bug",
        productId: "p-hq",
        productName: "Bolster HQ",
        title: "Split view focus jumps",
        notes: "broken",
        severity: "high",
      },
      { id: "u1", name: "Jordan Blake" },
    );

    assert.equal(created.status, "needs_context");
    assert.equal(created.messages.length, 1);
    assert.equal(created.messages[0].autoAsk, true);

    const merged = await reqs.upvoteAndMerge(
      created.id,
      {
        notes: "Happens on Asana tab too",
        customers: ["sarah@northstarbuilds.com"],
        severity: "critical",
      },
      { id: "u2", name: "Alex Rivera" },
    );

    assert.equal(merged.votes, 2);
    assert.equal(merged.severity, "critical");
    assert.deepEqual(merged.customers, ["sarah@northstarbuilds.com"]);
    assert.deepEqual(merged.coPosters, ["Alex Rivera"]);
    assert.equal(merged.messages.length, 2);
    assert.match(merged.messages[1].text, /\+1 \(2 total\)/);
  });
});
