import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startServer } from "./helpers.mjs";

/* Who hears of a change to a folder: also those who were only named on something in it,
   and who may not know about the folder. */

let hq;
before(async () => {
  hq = await startServer();
  await hq.join("cleo");
  await hq.join("dev");
});
after(() => hq.close());

const done = async (method, path, as, body) => {
  const res = await hq.call(method, `/files${path}`, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const make = async (input) =>
  (await done("POST", "", "ana", { kind: "page", ...input })).file;

/** What each person is told while `work` goes on. */
async function toldDuring(work) {
  const people = ["ben", "cleo", "dev"];
  const ears = await Promise.all(people.map((p) => hq.listen(p)));
  await work();
  const said = await Promise.all(ears.map((e) => e.stop()));
  return Object.fromEntries(
    people.map((p, i) => [
      p,
      [...said[i].matchAll(/event: file_changed\ndata: (.*)/g)].map(
        ([, data]) => JSON.parse(data),
      ),
    ]),
  );
}

test("someone named on a file in a folder hears when the folder goes", async () => {
  const folder = await make({
    kind: "folder",
    title: "Board",
    access: "private",
  });
  const inner = await make({ kind: "folder", parentId: folder.id });
  const file = await make({ title: "Offer", parentId: inner.id });
  const other = await make({ title: "Salaries", parentId: folder.id });
  await done("POST", `/${folder.id}/people`, "ana", {
    people: { ben: "editor" },
  });
  await done("POST", `/${file.id}/people`, "ana", {
    people: { cleo: "viewer" },
  });

  for (const [method, path] of [
    ["POST", "/trash"],
    ["POST", "/untrash"],
    ["POST", "/trash"],
    ["DELETE", ""],
  ]) {
    const told = await toldDuring(() =>
      done(method, `/${folder.id}${path}`, "ana"),
    );
    const say = `${method} ${path}`;
    assert.deepEqual(told.ben, [{ fileId: folder.id, tree: true }], say);
    // Only of the file that is hers, and not of what it is in or beside.
    assert.deepEqual(told.cleo, [{ fileId: file.id, tree: true }], say);
    assert.deepEqual(told.dev, [], say);
  }
  assert.equal(
    (await hq.call("GET", `/files/${other.id}`, { as: "ana" })).status,
    404,
  );
});
