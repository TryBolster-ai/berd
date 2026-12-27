import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createTables } from "../mods/tables.mjs";
import { startServer } from "./helpers.mjs";

let hq;

before(async () => {
  hq = await startServer();
});

after(async () => {
  await hq?.close();
});

test("mod tables support upsert, insert, filter, sort, count, delete, and space isolation", async () => {
  const tables = createTables({ db: hq.db });

  await tables.upsert("mod-1", "retention_snapshots", "2026-12-25", {
    day: "2026-12-25",
    cohort: "pro",
    activeUsers: 120,
    retainedPct: 82,
  });
  await tables.upsert("mod-1", "retention_snapshots", "2026-12-26", {
    day: "2026-12-26",
    cohort: "pro",
    activeUsers: 135,
    retainedPct: 85,
  });
  await tables.upsert("mod-1", "retention_snapshots", "2026-12-26-free", {
    day: "2026-12-26",
    cohort: "free",
    activeUsers: 310,
    retainedPct: 54,
  });

  // Draft space is completely isolated from published mod space
  await tables.insert("mod-1~user1", "retention_snapshots", {
    day: "2026-12-27",
    cohort: "pro",
    activeUsers: 999,
  });

  const names = await tables.names("mod-1");
  assert.equal(names.length, 1);
  assert.equal(names[0].name, "retention_snapshots");
  assert.equal(names[0].count, 3);

  const pro = await tables.list("mod-1", "retention_snapshots", {
    where: { cohort: "pro" },
    orderBy: "day",
    desc: true,
  });
  assert.equal(pro.total, 2);
  assert.deepEqual(
    pro.rows.map((r) => r.day),
    ["2026-12-26", "2026-12-25"],
  );

  // Upsert updates existing row without duplicating
  await tables.upsert("mod-1", "retention_snapshots", "2026-12-26", {
    day: "2026-12-26",
    cohort: "pro",
    activeUsers: 140,
    retainedPct: 87,
  });
  const updated = await tables.get(
    "mod-1",
    "retention_snapshots",
    "2026-12-26",
  );
  assert.equal(updated.activeUsers, 140);
  assert.equal(await tables.count("mod-1", "retention_snapshots"), 3);

  // Draft still has only its own row
  assert.equal(await tables.count("mod-1~user1", "retention_snapshots"), 1);

  await tables.delete("mod-1", "retention_snapshots", "2026-12-25");
  assert.equal(await tables.count("mod-1", "retention_snapshots"), 2);

  await tables.clear("mod-1");
  assert.equal(await tables.count("mod-1", "retention_snapshots"), 0);
  assert.equal(await tables.count("mod-1~user1", "retention_snapshots"), 1);
});
