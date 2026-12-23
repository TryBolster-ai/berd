import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(async () => {
  await clearFiles(hq.db);
  await hq.db.exec("DELETE FROM hq_file_text");
  await hq.db.exec("DELETE FROM hq_file_marks");
});

const done = async (method, route, as, body) => {
  const res = await hq.call(method, `/files${route}`, { as, body });
  assert.equal(res.status, 200, `${method} ${route}: ${res.body?.error}`);
  return res.body;
};
const create = async (as, title, markdown = "", more = {}) =>
  (await done("POST", "", as, { kind: "page", title, markdown, ...more })).file;
const find = async (as, q) =>
  (await done("GET", `/search?q=${encodeURIComponent(q)}`, as)).hits;
const titles = async (as, q) => (await find(as, q)).map((h) => h.title);

test("names come before contents, and every word has to be there", async () => {
  await create("ben", "Notes", "The launch budget is in here");
  await create("ben", "Launch budget");
  await create("ben", "Launch party");
  assert.deepEqual(await titles("ana", "launch budget"), [
    "Launch budget",
    "Notes",
  ]);
  // One word in the name and the other in the text.
  assert.deepEqual(await titles("ana", "notes budget"), ["Notes"]);
  const [, notes] = await find("ana", "launch budget");
  assert.match(notes.snippet, /launch budget/);
});

test("a phrase has to be there as it is written", async () => {
  await create("ben", "One", "The fourth quarter plan");
  await create("ben", "Two", "A plan for the fourth quarter");
  assert.deepEqual(await titles("ben", '"quarter plan"'), ["One"]);
  // Not closed yet, while someone types.
  assert.deepEqual(await titles("ben", '"quarter pl'), ["One"]);
});

test("minus leaves files out by name and by content", async () => {
  await create("ben", "Plan");
  await create("ben", "Plan draft");
  await create("ben", "Plan B", "Still a draft");
  assert.deepEqual(await titles("ben", "plan -draft"), ["Plan"]);
});

test("title: looks only at names", async () => {
  await create("ben", "Budget");
  await create("ben", "Other", "budget");
  assert.deepEqual(await titles("ben", "title:budget"), ["Budget"]);
});

test("type, owner, star and date narrow a search down", async () => {
  await create("ben", "Trip", "", { kind: "folder" });
  const mine = await create("ana", "Trip notes");
  await create("ben", "Trip costs");
  await done("POST", `/${mine.id}/star`, "ben", { on: true });
  assert.deepEqual(await titles("ben", "trip type:folder"), ["Trip"]);
  assert.deepEqual(await titles("ben", "trip type:pa owner:ana"), [
    "Trip notes",
  ]);
  assert.deepEqual(await titles("ben", "owner:me type:page"), ["Trip costs"]);
  assert.deepEqual(await titles("ben", "is:starred"), ["Trip notes"]);
  // A star is each person's own.
  assert.deepEqual(await titles("ana", "is:starred"), []);
  assert.deepEqual(await titles("ben", "trip before:2020-01-01"), []);
  assert.equal((await titles("ben", "trip after:2020-01-01")).length, 3);
  // Nothing is left out by an operator that is not finished.
  assert.equal((await titles("ben", "trip owner:")).length, 3);
});

test("accents and capitals do not matter, and signs are just letters", async () => {
  await create("ben", "Café", "CRÈME brûlée");
  await create("ben", "Sale", "100% off_now");
  assert.deepEqual(await titles("ben", "cafe"), ["Café"]);
  assert.deepEqual(await titles("ben", "crème"), ["Café"]);
  assert.deepEqual(await titles("ben", "100%"), ["Sale"]);
  assert.deepEqual(await titles("ben", "off%now"), []);
});

test("never finds what someone may not open, in the trash, or sees only as an admin", async () => {
  await create("ben", "Secret plan", "plan", { access: "private" });
  const old = await create("ana", "Old plans", "", { kind: "folder" });
  await create("ana", "Older plan", "", { parentId: old.id });
  await create("ana", "Hidden plan", "plan", { access: "private" });
  await done("POST", `/${old.id}/trash`, "ana", {});
  assert.deepEqual(await titles("ben", "plan"), ["Secret plan"]);
  assert.deepEqual(await titles("ana", "plan"), ["Hidden plan"]);
});

test("the name that was typed comes before others with the same words", async () => {
  await create("ben", "Plan 4");
  await create("ben", "Plan 40");
  await create("ben", "4 plans");
  await create("ben", "Notes", "plan 4");
  assert.deepEqual(await titles("ben", "plan 4"), [
    "Plan 4",
    "Plan 40",
    "4 plans",
    "Notes",
  ]);
});

test("a file in the text of a page is found as that page", async () => {
  const page = await create("ben", "Meeting", "What we said");
  const res = await hq.call(
    "POST",
    `/files/upload?name=figures.txt&parentId=${page.id}&inPage=1`,
    { as: "ben", raw: "Turnover grew by a quarter" },
  );
  assert.equal(res.status, 200);
  const [hit, ...others] = await find("ben", "turnover quarter");
  assert.equal(hit.fileId, page.id);
  assert.match(hit.snippet, /Turnover grew/);
  assert.equal(others.length, 0);
  assert.deepEqual(await titles("ben", "figures.txt"), ["Meeting"]);
  assert.deepEqual(await titles("ben", "meeting -turnover"), []);
});
