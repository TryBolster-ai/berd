import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { markdownToPage } from "../shared/page/format.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

/* A file that is made from others is whole or not there: everything in it points at its
   own parts, however deep, and nothing stays of one that could not be finished. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const ask = (method, path, as, body) =>
  hq.call(method, `/files${path}`, { as, body });
const done = async (...args) => {
  const { status, body } = await ask(...args);
  assert.equal(status, 200, `${args[0]} ${args[1]}: ${body?.error}`);
  return body;
};
const create = async (title, more = {}) =>
  (await done("POST", "", "ana", { kind: "page", title, ...more })).file;
const write = (id, text) =>
  hq.server.files.pages.replace("ana", id, markdownToPage(text), {
    kind: "edit",
  });
const save = async (id) => (await done("POST", `/${id}/template`, "ana")).file;
const use = async (template, as = "ana") =>
  (await done("POST", "/templates", as, { template })).file;
const list = async () => (await done("GET", "", "ana")).files;
const withContents = async (id) => {
  const files = await list();
  const inside = (at) =>
    files.filter((f) => f.parentId === at).flatMap((f) => [f, ...inside(f.id)]);
  return [files.find((f) => f.id === id), ...inside(id)];
};

/** A page with two databases that are linked with each other, and pages in their rows
    that have pages in them. */
const studio = async () => {
  const page = await create("Studio");
  const make = (title) =>
    create(title, { kind: "database", parentId: page.id });
  const [jobs, clients] = [await make("Jobs"), await make("Clients")];
  await done("POST", `/${jobs.id}/database`, "ana", {
    changes: [
      {
        do: "column.add",
        column: {
          id: "for",
          name: "For",
          type: "relation",
          databaseId: clients.id,
        },
        both: "Jobs",
      },
    ],
  });
  const add = async (id, row) =>
    (await done("POST", `/${id}/database/rows`, "ana", { rows: [row] }))
      .files[0].id;
  const ada = await add(clients.id, { title: "Ada" });
  const roof = await add(jobs.id, { title: "Roof", values: { for: [ada] } });
  const notes = await create("Notes", { parentId: roof });
  const deep = await create("Deep", { parentId: notes.id });
  await write(notes.id, `::page{id="${deep.id}"}`);
  await write(deep.id, `See [@Ada](mention:file/${ada})`);
  await write(roof, `::page{id="${notes.id}"}`);
  await write(
    page.id,
    `::database{id="${jobs.id}"}\n\n::database{id="${clients.id}"}`,
  );
  return page;
};

test("two databases that point at each other do so in what is made from them", async () => {
  const page = await studio();
  const first = await withContents(page.id);
  const made = await use((await save(page.id)).id);
  const files = await withContents(made.id);
  assert.equal(files.length, first.length);

  // Not one word of it leads to where it came from.
  const said = [JSON.stringify(files)];
  for (const f of files.filter((f) => f.kind === "page"))
    said.push((await done("GET", `/${f.id}/markdown`, "ana")).markdown);
  for (const { id, title } of first)
    assert.ok(!said.some((s) => s.includes(id)), title);

  const named = (title) => files.find((f) => f.title === title);
  const [jobs, clients] = [named("Jobs"), named("Clients")];
  const back = clients.props.columns.find((c) => c.mirrorOf);
  assert.equal(back.databaseId, jobs.id);
  const table = async (id) =>
    (await done("GET", `/${id}/markdown`, "ana")).markdown;
  assert.match(await table(clients.id), /Ada.*Roof/);
  // A choice on one side is there on the other, and only in this pair.
  await done("PATCH", `/${clients.id}/database/rows`, "ana", {
    rows: [{ id: named("Ada").id, values: { [back.id]: [] } }],
  });
  assert.doesNotMatch(await table(jobs.id), /Roof.*Ada/);
  const old = first.find((f) => f.title === "Jobs");
  assert.match(await table(old.id), /Roof.*Ada/);
});

test("a template in a page that becomes one is a page like the others", async () => {
  const page = await create("Handbook");
  const inner = await create("Review", {
    parentId: page.id,
    props: { template: true },
  });
  await write(inner.id, "By [@Me](mention:person/me)");
  const template = await save(page.id);
  const made = await use(template.id, "ben");
  for (const id of [template.id, made.id]) {
    const [, child] = await withContents(id);
    assert.equal(child.props?.template, undefined);
  }
  const [, child] = await withContents(made.id);
  const { markdown } = await done("GET", `/${child.id}/markdown`, "ben");
  assert.match(markdown, /mention:person\/ben/, "it is filled in too");
});

/** What `work` leaves behind when HQ cannot make the pages that are in something. */
const withoutPagesInside = async (work) => {
  const { tree } = hq.server.files;
  const { create: make } = tree;
  tree.create = async (userId, input) => {
    if (input.kind === "page" && input.parentId)
      throw new Error("The disk is full");
    return make(userId, input);
  };
  const before = new Set((await list()).map((f) => f.id));
  try {
    assert.equal((await work()).status, 500);
  } finally {
    tree.create = make;
  }
  return (await list()).filter((f) => !before.has(f.id) && !f.trashed);
};

test("nothing stays of a copy that could not be finished", async () => {
  const page = await studio();
  const template = await save(page.id);
  for (const work of [
    () => ask("POST", `/${page.id}/copy`, "ana", {}),
    () => ask("POST", `/${page.id}/template`, "ana"),
    () => ask("POST", "/templates", "ana", { template: template.id }),
  ])
    assert.deepEqual(await withoutPagesInside(work), []);
});

test("an empty page that could not be filled is empty still", async () => {
  const page = await create("");
  const left = await withoutPagesInside(() =>
    ask("POST", `/${page.id}/template/start`, "ana", {
      template: "ready-project-brief",
    }),
  );
  assert.deepEqual(left, []);
});
