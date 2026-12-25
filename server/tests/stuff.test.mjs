import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";

/* "Stuff": the company's own folders in the sidebar. Ana is admin and in #secret, Ben
   is neither. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => hq.db.exec("DELETE FROM stuff_places"));

const places = async (as = "ana") =>
  (await hq.call("GET", "/stuff?in=files", { as })).body.places;
const ids = async (as) => (await places(as)).map((p) => p.id);
const place = (id, parentId = null, position = 1, as = "ana") =>
  hq.call("POST", "/stuff/places", {
    as,
    body: { moves: [{ id, parentId, position }] },
  });
const remove = (id, as = "ana") =>
  hq.call("DELETE", `/stuff/places/${encodeURIComponent(id)}`, { as });
const folder = async (title, parentId = null, position = 1) =>
  (
    await hq.call("POST", "/stuff/folders", {
      as: "ana",
      body: { title, parentId, position },
    })
  ).body.place.id;
/** Ben may change the sidebar for as long as this takes. */
const withBenArranging = async (work) => {
  const may = (json) =>
    hq.db.exec("UPDATE users SET permissions_json = ? WHERE id = 'ben'", [
      json,
    ]);
  await may('["sidebar"]');
  await work();
  await may(null);
};
const makeFile = async (as, more = {}) =>
  (
    await hq.call("POST", "/files", {
      as,
      body: { kind: "page", title: "Plan", ...more },
    })
  ).body.file.id;

test("everyone sees the same folders and what is in them", async () => {
  const marketing = await folder("  Marketing  ");
  const ads = await folder("Ads", marketing, 2);
  assert.equal((await place("channel:bugs", ads)).status, 200);
  await place("section:files", marketing, 1);
  const seen = await places("ben");
  assert.deepEqual(seen, await places("ana"));
  assert.deepEqual(
    seen.map(({ id, parentId, title }) => [id, parentId, title]).sort(),
    [
      ["channel:bugs", ads, ""],
      ["section:files", marketing, ""],
      [ads, marketing, "Ads"],
      [marketing, null, "Marketing"],
    ].sort(),
  );
});

test("only people who may change the sidebar can change it", async () => {
  const marketing = await folder("Marketing");
  for (const [method, path, body] of [
    ["POST", "/stuff/folders", { title: "Mine", position: 1 }],
    ["PATCH", `/stuff/folders/${marketing}`, { title: "Mine" }],
    ["DELETE", `/stuff/places/${marketing}`],
    ["POST", "/stuff/places", { moves: [{ id: "channel:bugs", position: 1 }] }],
  ])
    assert.equal(
      (await hq.call(method, path, { as: "ben", body })).status,
      403,
      path,
    );
  assert.deepEqual(await ids(), [marketing]);
});

test("a private channel is not named to who is not in it", async () => {
  const marketing = await folder("Marketing");
  await place("channel:secret", marketing, 2);
  assert.deepEqual(await ids("ana"), [marketing, "channel:secret"]);
  assert.deepEqual(await ids("ben"), [marketing]);

  // Someone who may arrange the sidebar cannot find it out by moving it either.
  await hq.db.exec(
    `UPDATE users SET permissions_json = '["sidebar"]' WHERE id = 'ben'`,
  );
  const answers = [];
  for (const id of ["channel:secret", "channel:nothing"]) {
    const [put, taken] = [
      await place(id, null, 1, "ben"),
      await remove(id, "ben"),
    ];
    answers.push([put.status, put.body, taken.status, taken.body]);
  }
  assert.deepEqual(answers[0], answers[1]);
  assert.equal(answers[0][0], 404);
  // It goes along when he deletes the folder it is in.
  assert.equal((await remove(marketing, "ben")).status, 200);
  assert.deepEqual(await ids("ana"), ["channel:secret"]);
  await hq.db.exec("UPDATE users SET permissions_json = NULL WHERE id = 'ben'");
});

test("a private file and a list in a private channel are not told either", async () => {
  const [mine, open] = [
    await makeFile("ana", { access: "private" }),
    await makeFile("ana"),
  ];
  const { list } = (
    await hq.call("POST", "/workflows/lists", {
      as: "ana",
      body: {
        name: "Leads",
        channelId: "secret",
        fields: [{ key: "name", label: "Name", type: "text" }],
      },
    })
  ).body;
  for (const id of [`file:${mine}`, `file:${open}`, `list:${list.id}`])
    assert.equal((await place(id)).status, 200, id);
  assert.equal((await ids("ana")).length, 3);
  assert.deepEqual(await ids("ben"), [`file:${open}`]);
});

test("a folder of Files holds everything, as one that is made here does", async () => {
  const finance = await makeFile("ana", { kind: "folder", title: "Finance" });
  const q4 = await folder("Q4", `file:${finance}`, 2);
  assert.equal((await place("channel:bugs", `file:${finance}`)).status, 200);
  assert.equal((await place("page:systems", q4)).status, 200);
  assert.deepEqual(
    (await places("ben")).map((p) => [p.id, p.parentId]).sort(),
    [
      ["channel:bugs", `file:${finance}`],
      ["page:systems", q4],
      [q4, `file:${finance}`],
    ].sort(),
  );
  // Files are moved there in Files, or they would be in it twice.
  const plan = await makeFile("ana");
  assert.equal((await place(`file:${plan}`, `file:${finance}`)).status, 400);
  // Only folders, and only those that are there.
  for (const parent of [`file:${plan}`, "file:nothing"])
    assert.equal((await place("channel:bugs", parent)).status, 404, parent);
});

test("what is in a private folder of Files is not told to who may not open it", async () => {
  const pay = await makeFile("ana", { kind: "folder", access: "private" });
  const layoffs = await folder("Layoffs", `file:${pay}`);
  await place("channel:bugs", `file:${pay}`);
  await place("page:systems", layoffs);
  await place("section:channels", layoffs);
  const deep = await folder("Deep", "section:channels");
  assert.equal((await ids("ana")).length, 5);
  // Not the folders in it either. What everyone knows is where it comes from for him,
  // and what is in a section stays with that.
  assert.deepEqual(await ids("ben"), [deep]);
  assert.doesNotMatch(JSON.stringify(await places("ben")), /Layoffs|file:/);

  await withBenArranging(async () => {
    const answers = [];
    for (const parent of [`file:${pay}`, "file:nothing"])
      answers.push(await place("channel:general", parent, 1, "ben"));
    assert.deepEqual(answers[0].body, answers[1].body);
    assert.deepEqual([answers[0].status, answers[1].status], [404, 404]);
  });
});

test("a folder in a private folder of Files is not there for who may not open it", async () => {
  const pay = await makeFile("ana", { kind: "folder", access: "private" });
  const layoffs = await folder("Layoffs", `file:${pay}`);
  const inIt = await folder("January", layoffs);
  const before = await places();
  await withBenArranging(async () => {
    // He may know its id from before it was put there.
    const tried = async (id) => {
      const path = `/stuff/folders/${id}`;
      const answers = [
        await place(id, null, 1, "ben"),
        await place("channel:bugs", id, 1, "ben"),
        await remove(id, "ben"),
        await hq.call("PATCH", path, { as: "ben", body: { title: "Mine" } }),
        await hq.call("POST", "/stuff/folders", {
          as: "ben",
          body: { title: "Mine", parentId: id, position: 1 },
        }),
      ];
      return answers.map((a) => [a.status, a.body]);
    };
    const nothing = await tried("folder:nothing");
    assert.ok(nothing.every(([status]) => status === 404));
    assert.deepEqual(await tried(layoffs), nothing);
    assert.deepEqual(await tried(inIt), nothing);
  });
  assert.deepEqual(await places(), before);
});

test("what only makes room does not leave a folder", async () => {
  const pay = await makeFile("ana", { kind: "folder", access: "private" });
  await place("section:products", `file:${pay}`, 7);
  await withBenArranging(async () => {
    // For him Products is at the top, so it is among what gets a new order there.
    const moves = ["channel:bugs", "section:products", "section:files"].map(
      (id, i) => ({ id, parentId: null, position: i + 1, makesRoom: i > 0 }),
    );
    const body = { moves };
    const { status } = await hq.call("POST", "/stuff/places", {
      as: "ben",
      body,
    });
    assert.equal(status, 200);
  });
  assert.deepEqual(
    (await places()).map((p) => [p.id, p.parentId, p.position]).sort(),
    [
      ["channel:bugs", null, 1],
      ["section:files", null, 3],
      ["section:products", `file:${pay}`, 7],
    ],
  );
});

test("an app from before takes nothing out of a folder of Files to make room", async () => {
  const finance = await makeFile("ana", { kind: "folder" });
  const q4 = await folder("Q4", `file:${finance}`);
  await place("section:products", `file:${finance}`, 7);
  await place("page:systems", q4, 8);
  // It has both at the top, and does not say that they only make room.
  const send = (moves) =>
    hq.call("POST", "/stuff/places", { as: "ana", body: { moves } });
  const all = ["channel:bugs", "section:products", "page:systems"];
  const moves = all.map((id, i) => ({ id, parentId: null, position: i + 1 }));
  assert.equal((await send(moves)).status, 200);
  const isIn = async () =>
    Object.fromEntries((await places()).map((p) => [p.id, p.parentId]));
  const now = await isIn();
  assert.equal(now["channel:bugs"], null);
  assert.equal(now["section:products"], `file:${finance}`);
  assert.equal(now["page:systems"], q4);
  // One by itself was moved by a person.
  assert.equal((await send([moves[1]])).status, 200);
  assert.equal((await isIn())["section:products"], null);
});

test("a private folder of Files between two others is no reason to refuse", async () => {
  const mine = await folder("Mine");
  const shown = await makeFile("ana", { kind: "folder" });
  const between = await makeFile("ana", {
    kind: "folder",
    parentId: shown,
    access: "private",
  });
  const open = await makeFile("ana", {
    kind: "folder",
    parentId: between,
    access: "public",
  });
  await place(`file:${shown}`, mine);
  // Ben has it at the top of Files, so nothing tells him that it is in there.
  await withBenArranging(async () => {
    assert.equal((await place(mine, `file:${open}`, 1, "ben")).status, 200);
  });
  await hq.db.exec("DELETE FROM stuff_places WHERE id = ?", [mine]);
  const again = await folder("Mine");
  await place(`file:${shown}`, again);
  assert.equal((await place(again, `file:${open}`)).status, 400);

  // An admin may open what others keep to themselves, and HQ does not show it to them.
  const bens = await makeFile("ben", { kind: "folder", access: "private" });
  await withBenArranging(async () => {
    await place("section:channels", `file:${bens}`, 1, "ben");
  });
  assert.equal((await place("section:files", "section:channels")).status, 200);
});

test("a way up that someone does not see is no reason to refuse", async () => {
  const pay = await makeFile("ana", { kind: "folder", access: "private" });
  await place("section:channels", `file:${pay}`);
  await withBenArranging(async () => {
    const put = await place("section:files", "section:channels", 1, "ben");
    assert.equal(put.status, 200);
  });
  // Nor is a folder that is in the trash.
  await hq.db.exec("DELETE FROM stuff_places");
  await place("section:channels", `file:${pay}`);
  assert.equal((await place("section:files", "section:channels")).status, 400);
  await hq.call("POST", `/files/${pay}/trash`, { as: "ana", body: {} });
  assert.equal((await place("section:files", "section:channels")).status, 200);
});

test("a folder of Files that is deleted for good leaves nothing behind", async () => {
  const pay = await makeFile("ana", { kind: "folder", access: "private" });
  const inner = await makeFile("ana", { kind: "folder", parentId: pay });
  const layoffs = await folder("Layoffs", `file:${inner}`);
  await folder("January", layoffs);
  await place("section:channels", `file:${pay}`);
  await place(`file:${pay}`, null);
  const kept = await folder("Kept", "section:channels");
  await hq.call("POST", `/files/${pay}/trash`, { as: "ana", body: {} });
  const gone = await hq.call("DELETE", `/files/${pay}`, { as: "ana" });
  assert.equal(gone.status, 200);
  const left = await hq.db.queryAll("SELECT id FROM stuff_places");
  assert.deepEqual(
    left.map((p) => p.id),
    [kept],
  );
});

test("an app from before has what is in a folder of Files where it comes from", async () => {
  const finance = await makeFile("ana", { kind: "folder" });
  const marketing = await folder("Marketing");
  await place("channel:bugs", `file:${finance}`);
  await place("section:channels", `file:${finance}`);
  await folder("Q4", `file:${finance}`);
  const { body } = await hq.call("GET", "/stuff", { as: "ana" });
  assert.deepEqual(
    body.places.map((p) => p.id),
    [marketing],
  );
});

test("two folders of Files that are moved into each other at once stay somewhere", async () => {
  for (let round = 0; round < 5; round += 1) {
    const [a, b] = [
      await makeFile("ana", { kind: "folder" }),
      await makeFile("ana", { kind: "folder" }),
    ];
    const move = (id, parentId) =>
      hq.call("PATCH", `/files/${id}`, { as: "ana", body: { parentId } });
    const answers = await Promise.all([move(a, b), move(b, a)]);
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 400]);
  }
});

test("a folder cannot go inside itself through Files either", async () => {
  const outer = await makeFile("ana", { kind: "folder", title: "Outer" });
  const inner = await makeFile("ana", {
    kind: "folder",
    title: "Inner",
    parentId: outer,
  });
  const mine = await folder("Mine", `file:${inner}`);
  // By the folder in Files, and by the section that a file at the top is in.
  for (const id of [`file:${outer}`, `file:${inner}`, "section:files"])
    assert.equal((await place(id, mine)).status, 400, id);
  // Once it is elsewhere here, the section can go in it.
  assert.equal((await place(`file:${outer}`)).status, 200);
  assert.equal((await place("section:files", mine)).status, 200);
  assert.equal((await place(`file:${outer}`, "section:files")).status, 400);
});

test("deleting a folder in a folder of Files leaves the files to Files", async () => {
  const finance = await makeFile("ana", { kind: "folder", title: "Finance" });
  const plan = await makeFile("ana");
  const q4 = await folder("Q4", `file:${finance}`);
  await place("channel:bugs", q4);
  await place(`file:${plan}`, q4);
  assert.equal((await remove(q4)).status, 200);
  assert.deepEqual(
    (await places()).map((p) => [p.id, p.parentId]),
    [["channel:bugs", `file:${finance}`]],
  );
});

test("a folder cannot go inside itself, however it is tried", async () => {
  const outer = await folder("Outer");
  const inner = await folder("Inner", outer);
  assert.equal((await place(outer, inner)).status, 400);
  assert.equal((await place(outer, outer)).status, 400);
  await place("section:files", inner);
  assert.equal((await place(outer, "section:files")).status, 400);
  // All or nothing.
  const both = await hq.call("POST", "/stuff/places", {
    as: "ana",
    body: {
      moves: [
        { id: "channel:bugs", parentId: outer, position: 1 },
        { id: outer, parentId: inner, position: 1 },
      ],
    },
  });
  assert.equal(both.status, 400);
  assert.equal((await ids()).includes("channel:bugs"), false);
});

test("changes at the same time put no folder in itself, and nothing in a deleted one", async () => {
  for (let round = 0; round < 8; round++) {
    const [a, b, c] = [await folder("A"), await folder("B"), await folder("C")];
    const both = await Promise.all([place(a, b), place(b, a)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);

    // The channel has no place yet, so there is nothing of it that could be held.
    await Promise.all([place("channel:bugs", c), remove(c)]);
    assert.ok(!(await places()).some((p) => p.id === c || p.parentId === c));
    await hq.db.exec("DELETE FROM stuff_places");
  }
});

test("deleting a folder leaves what was in it in its place", async () => {
  const [a, b] = [await folder("A", null, 1), await folder("B", null, 3)];
  const x = await folder("X", null, 2);
  await place("page:systems", x, 2);
  await place("channel:bugs", x, 1);
  await remove(x);
  assert.deepEqual(await ids(), [a, "channel:bugs", "page:systems", b]);
  assert.ok((await places()).every((p) => p.parentId === null));
});

test("a section that is put back keeps what people put in it", async () => {
  const clients = await folder("Clients", "section:channels");
  await place("section:channels", await folder("Work"));
  assert.equal((await remove("section:channels")).status, 200);
  const found = (await places()).find((p) => p.id === clients);
  assert.equal(found.parentId, "section:channels");
});

test("only what HQ knows can be put there, and only in folders", async () => {
  const marketing = await folder("Marketing");
  for (const id of ["", "channel", "script:x", "section:people", "folder:none"])
    assert.equal((await place(id)).status, 404, id);
  for (const parent of ["folder:none", "channel:bugs", "section:people"])
    assert.equal((await place("channel:bugs", parent)).status, 404, parent);
  assert.equal((await place("channel:bugs", marketing, "x")).status, 400);
  assert.equal((await place("channel:bugs", marketing, null)).status, 400);
  assert.deepEqual(await ids(), [marketing]);
});

test("everyone hears that it changed, and nothing about what", async () => {
  const ben = await hq.listen("ben");
  await place("channel:secret");
  const heard = await ben.stop();
  assert.match(heard, /event: stuff_changed\ndata: \{\}\n/);
  assert.doesNotMatch(heard, /secret/);
});

test("a new channel does not take the place of a deleted one", async () => {
  const change = (body) =>
    hq.call("POST", "/workspace/changes", {
      as: "ana",
      body: { change: { id: `stuff-${process.pid}-${body.op}`, ...body } },
    });
  await change({
    collection: "channels",
    key: "short",
    op: "create",
    value: { name: "short", private: false, memberIds: ["ana"] },
  });
  assert.equal((await place("channel:short")).status, 200);
  await change({ collection: "channels", key: "short", op: "delete" });
  const left = await hq.db.queryAll("SELECT id FROM stuff_places");
  assert.deepEqual(left, []);
});
