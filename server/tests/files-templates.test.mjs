import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { readyParts, readyTemplates } from "../files/templates/ready.mjs";
import { pageToMarkdown } from "../shared/page/format.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

/* Templates: files that others are made from, and those that come with HQ. */

let hq;
before(async () => {
  hq = await startServer();
  await hq.join("cleo");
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
const create = async (as, input) =>
  (await done("POST", "", as, { kind: "page", ...input })).file;
const markdown = async (as, { id }) =>
  (await done("GET", `/${id}/markdown`, as)).markdown;
const save = async (as, { id }) =>
  (await done("POST", `/${id}/template`, as)).file;
const use = async (as, template, more = {}) =>
  (
    await done("POST", "/templates", as, {
      template,
      today: "2026-03-05",
      ...more,
    })
  ).file;
const list = async (as) => (await done("GET", "", as)).files;
const inside = async (as, { id }) =>
  (await list(as))
    .filter((f) => f.parentId === id)
    .sort((a, b) => a.position - b.position);
const upload = async (as, parentId) =>
  (
    await hq.call(
      "POST",
      `/files/upload?name=plan.png&parentId=${parentId}&inPage=1`,
      { as, raw: "png" },
    )
  ).body.file;
/** As if someone typed it. */
const write = async (as, { id }, text) => {
  const { markdownToPage } = await import("../shared/page/format.mjs");
  await hq.server.files.pages.replace(as, id, markdownToPage(text), {
    kind: "edit",
  });
};

/** A page with a picture, a page and a database in it, and links to each. */
const project = async (as, more) => {
  const page = await create(as, { title: "Bridge", icon: "🌉", ...more });
  const picture = await upload(as, page.id);
  const notes = await create(as, { title: "Notes", parentId: page.id });
  const tasks = await create(as, {
    kind: "database",
    title: "Tasks",
    parentId: page.id,
  });
  await done("POST", `/${tasks.id}/database`, as, {
    changes: [
      { do: "column.add", column: { id: "who", name: "Who", type: "person" } },
      { do: "column.add", column: { id: "due", name: "Due", type: "date" } },
      {
        do: "column.add",
        column: {
          id: "after",
          name: "After",
          type: "relation",
          databaseId: tasks.id,
        },
      },
    ],
  });
  const { files: rows } = await done("POST", `/${tasks.id}/database/rows`, as, {
    rows: [{ title: "Dig" }, { title: "Pour" }],
  });
  await done("PATCH", `/${tasks.id}/database/rows`, as, {
    rows: [{ id: rows[1].id, values: { after: [rows[0].id] } }],
  });
  await done("PATCH", `/${page.id}`, as, {
    cover: `hq-file:${picture.id}?y=20`,
  });
  await write(
    as,
    page,
    [
      `![Plan](hq-file:${picture.id})`,
      `::page{id="${notes.id}"}`,
      `::database{id="${tasks.id}"}`,
      `See [@Notes](mention:file/${notes.id}) and [the top](https://hq.test/#file=${page.id}&at=b1)`,
      "By [@Me](mention:person/me) on [@Today](mention:date/today)",
    ].join("\n\n"),
  );
  return { page, picture, notes, tasks, rows };
};

test("a page is kept as a template with everything in it, and the page stays what it was", async () => {
  const { page, tasks, notes, picture } = await project("ben");
  const template = await save("ben", page);
  assert.equal(template.title, "Bridge");
  assert.equal(template.icon, "🌉");
  assert.equal(template.parentId, null);
  assert.equal(template.props.template, true);
  assert.equal((await done("GET", `/${page.id}`, "ben")).file.props, null);

  const text = await markdown("ben", template);
  for (const { id } of [page, tasks, notes, picture])
    assert.equal(text.includes(id), false, "it points only at its own");
  assert.match(text, /mention:person\/me/, "it is not used yet");
  assert.match(text, /mention:date\/today/);

  // Whatever happens to one does nothing to the other.
  await write("ben", page, "Built");
  await done("POST", `/${tasks.id}/trash`, "ben");
  assert.equal(await markdown("ben", template), text);
});

test("using one gives a new file with links of its own, for whoever uses it and today", async () => {
  const { page } = await project("ben");
  const template = await save("ben", page);
  const made = await use("cleo", template.id);
  assert.equal(made.title, "Bridge");
  assert.equal(made.ownerId, "cleo");
  assert.equal(made.props?.template, undefined);

  const files = await inside("cleo", made);
  const of = (kind) => files.find((f) => f.kind === kind).id;
  const text = await markdown("cleo", made);
  assert.ok(text.includes(`hq-file:${of("image")}`));
  assert.ok(text.includes(`::page{id="${of("page")}"}`));
  assert.ok(text.includes(`::database{id="${of("database")}"}`));
  assert.ok(text.includes(`mention:file/${of("page")}`));
  assert.ok(text.includes(`#file=${made.id}&at=b1`), text);
  assert.ok(text.includes("[@cleo](mention:person/cleo)"));
  assert.ok(text.includes("](mention:date/2026-03-05)"));
  assert.equal(made.cover, `hq-file:${of("image")}?y=20`);

  // A row that names another row names the one beside it.
  const rows = await inside("cleo", { id: of("database") });
  assert.deepEqual(
    rows.map((r) => r.title),
    ["Dig", "Pour"],
  );
  assert.deepEqual(rows[1].props.values.after, [rows[0].id]);
  const tasks = files.find((f) => f.kind === "database");
  assert.equal(
    tasks.props.columns.find((c) => c.id === "after").databaseId,
    tasks.id,
  );

  const history = await done("GET", `/${made.id}/history`, "cleo");
  assert.equal(history.versions.length, 1, "its history starts with it");
  assert.deepEqual(
    history.events.map((e) => [e.kind, e.userId]),
    [["created", "cleo"]],
  );
});

test("comments and proposals stay with the page they are about", async () => {
  const page = await create("ben", { markdown: "Our prices" });
  await done("POST", `/${page.id}/comments`, "cleo", { text: "Too low" });
  await hq.server.files.pages.replace(
    "cleo",
    page.id,
    (doc) => ({
      ...doc,
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Our high prices" }],
        },
      ],
    }),
    { kind: "edit" },
    { suggest: { id: "1-a", user: "cleo" } },
  );
  const template = await save("ben", page);
  assert.equal(await markdown("ben", template), "Our prices");
  const { comments } = await done("GET", `/${template.id}/comments`, "ben");
  assert.deepEqual(comments, []);
});

test("a template is for those who could see the page, and others never hear of it", async () => {
  const open = await save("ben", await create("ben", { title: "Open" }));
  assert.equal(open.everyone, "editor");
  const page = await create("ben", { title: "Pay", access: "private" });
  const own = await save("ben", page);
  assert.equal(own.everyone, null);
  assert.equal(
    (await list("cleo")).some((f) => f.id === own.id),
    false,
  );
  for (const [method, path, body] of [
    ["POST", `/${own.id}/template`],
    ["POST", "/templates", { template: own.id }],
  ])
    assert.equal((await ask(method, path, "cleo", body)).status, 404);

  // Shared like any file. What comes of it at the top is not for more people.
  await done("POST", `/${own.id}/people`, "ben", {
    people: { cleo: "viewer" },
  });
  const made = await use("cleo", own.id);
  assert.equal(made.everyone, null);
  assert.equal(made.ownerId, "cleo");
  assert.equal((await ask("GET", `/${made.id}`, "ben")).status, 404);
});

test("what is made is for whoever its folder is for, or for one person", async () => {
  const template = await save("ben", await create("ben", { title: "Plan" }));
  const folder = await create("ben", { kind: "folder", access: "private" });
  const within = await use("ben", template.id, { parentId: folder.id });
  assert.equal(within.parentId, folder.id);
  assert.equal(within.access, null);
  assert.equal(within.everyone, null);
  const mine = await use("ben", template.id, { access: "private" });
  assert.equal(mine.everyone, null);
  assert.equal((await use("ben", template.id)).everyone, "editor");
  assert.equal(
    (
      await ask("POST", "/templates", "cleo", {
        template: "ready-meeting-notes",
        parentId: folder.id,
      })
    ).status,
    404,
  );
});

test("only a page or database with the mark is used as one", async () => {
  const page = await create("ben", { title: "Plan" });
  const folder = await create("ben", { kind: "folder" });
  const gone = await save("ben", page);
  await done("POST", `/${gone.id}/trash`, "ben");
  for (const template of [page.id, folder.id, gone.id, "ready-nothing", null])
    assert.equal(
      (await ask("POST", "/templates", "ben", { template })).status,
      404,
      String(template),
    );
  assert.equal(
    (await ask("POST", `/${folder.id}/template`, "ben")).status,
    400,
  );
  // A browser that was open since before cannot take the mark off or put it on.
  await done("PATCH", `/${page.id}`, "ben", { props: { template: true } });
  assert.equal(
    (await ask("GET", `/${page.id}`, "ben")).body.file.props.template,
    undefined,
  );
  const kept = await save("ben", page);
  await done("PATCH", `/${kept.id}`, "ben", { props: { small: true } });
  assert.deepEqual((await done("GET", `/${kept.id}`, "ben")).file.props, {
    small: true,
    template: true,
  });
});

test("search, mods, agents and “Linked from” leave templates out", async () => {
  const target = await create("ben", { title: "Prices" });
  const page = await create("ben", {
    title: "Scaffolding",
    markdown: `Scaffolding rental [@Prices](mention:file/${target.id})`,
  });
  const inner = await create("ben", {
    title: "Scaffolding rules",
    parentId: page.id,
  });
  const template = await save("ben", page);
  const found = (await done("GET", "/search?q=scaffolding", "ben")).hits;
  assert.deepEqual(
    found.map((h) => h.fileId).sort(),
    [page.id, inner.id].sort(),
  );
  const { files } = hq.server;
  const related = await files.related("ben", "scaffolding rental");
  assert.equal(
    related.some((f) => f.fileId === template.id),
    false,
  );
  const forMods = (await files.forMods.list()).map((f) => f.path);
  assert.ok(forMods.includes(page.id));
  assert.equal(forMods.includes(template.id), false);
  const linked = await done("GET", `/${target.id}/links`, "ben");
  assert.deepEqual(linked.pages, [page.id]);
});

test("an empty page starts from a template where it is", async () => {
  const folder = await create("ben", { kind: "folder", access: "private" });
  const page = await create("ben", { parentId: folder.id });
  const template = await save("ben", (await project("ben")).page);
  const { file } = await done("POST", `/${page.id}/template/start`, "ben", {
    template: template.id,
    today: "2026-03-05",
  });
  assert.equal(file.id, page.id);
  assert.equal(file.parentId, folder.id);
  assert.equal(file.title, "Bridge");
  assert.equal(file.icon, "🌉");
  assert.equal(file.props?.template, undefined);
  const text = await markdown("ben", page);
  const made = await inside("ben", page);
  assert.equal(made.length, 3);
  for (const f of made) assert.ok(text.includes(f.id), f.kind);
  assert.ok(text.includes(`#file=${page.id}&at=b1`));
  assert.ok(text.includes("mention:person/ben"));
  const { versions } = await done("GET", `/${page.id}/history`, "ben");
  assert.deepEqual(
    versions.map((v) => v.kind),
    ["template", "create"],
  );

  // Once there is something in it, nobody's words are replaced.
  const again = await ask("POST", `/${page.id}/template/start`, "ben", {
    template: "ready-meeting-notes",
  });
  assert.equal(again.status, 409);
  assert.equal(await markdown("ben", page), text);

  // A name and an icon it has already stay.
  const named = await create("ben", { title: "Monday", icon: "🌞" });
  const started = (
    await done("POST", `/${named.id}/template/start`, "ben", {
      template: "ready-meeting-notes",
    })
  ).file;
  assert.equal(started.title, "Monday");
  assert.equal(started.icon, "🌞");
  assert.equal(started.cover, "gradient:sand");
});

test("a template that an empty page started from can be taken back", async () => {
  const start = async (template) => {
    const page = await create("ben");
    const { done: what } = await done(
      "POST",
      `/${page.id}/template/start`,
      "ben",
      { template },
    );
    return { page, what };
  };
  const { page, what } = await start("ready-project-brief");
  const [tasks] = await inside("ben", page);
  const { file } = await done("POST", `/${page.id}/template/undo`, "ben", what);
  assert.deepEqual([file.title, file.icon, file.cover], ["", null, null]);
  assert.equal(await markdown("ben", page), "");
  assert.equal((await done("GET", `/${tasks.id}`, "ben")).file.trashed, true);

  // What someone wrote or changed since stays.
  const second = await start("ready-meeting-notes");
  await done("PATCH", `/${second.page.id}`, "ben", { title: "Monday" });
  const mine = { type: "paragraph", content: [{ type: "text", text: "Mine" }] };
  await hq.server.files.pages.replace(
    "ben",
    second.page.id,
    (now) => ({ ...now, content: [...now.content, mine] }),
    { kind: "edit" },
  );
  const elsewhere = await create("ben");
  second.what.started.made.push(elsewhere.id);
  const after = await done(
    "POST",
    `/${second.page.id}/template/undo`,
    "ben",
    second.what,
  );
  assert.equal(after.file.title, "Monday");
  assert.equal(await markdown("ben", second.page), "Mine");
  assert.equal(
    (await done("GET", `/${elsewhere.id}`, "ben")).file.trashed,
    false,
  );
});

test("whoever a template names is not told by those who use it", async () => {
  const page = await create("ben", {
    markdown: "Ask [@cleo](mention:person/cleo), says [@Me](mention:person/me)",
  });
  const template = await save("ben", page);
  await use("ben", template.id);
  const empty = await create("ben", {});
  await done("POST", `/${empty.id}/template/start`, "ben", {
    template: template.id,
  });
  const { notices } = await done("GET", "/inbox", "cleo");
  assert.deepEqual(
    notices.filter((n) => n.fileId !== page.id),
    [],
  );
});

test("the text of what new rows start from is filled in for each row", async () => {
  const { id } = await create("ben", { kind: "database" });
  const { files } = await done("POST", `/${id}/database/rows`, "ben", {
    rows: [{ title: "Visit" }],
    asTemplate: true,
  });
  await write(
    "ben",
    files[0],
    "[@Me](mention:person/me) went on [@Today](mention:date/today)",
  );
  const { files: rows } = await done("POST", `/${id}/database/rows`, "cleo", {
    rows: [{ title: "First" }],
    template: files[0].id,
    today: "2026-03-05",
  });
  const text = await markdown("cleo", rows[0]);
  assert.ok(text.includes("mention:person/cleo"));
  assert.ok(text.includes("mention:date/2026-03-05"));
});

test("a database that is a template brings what its rows start from, still to fill in", async () => {
  const bugs = await use("cleo", "ready-bug-triage");
  assert.equal(bugs.kind, "database");
  const files = await inside("cleo", bugs);
  const [report] = files.filter((f) => f.props.template);
  assert.deepEqual(report.props.values.reporter, ["me"]);
  assert.deepEqual(report.props.values.since, { start: "today" });
  const [example] = files.filter((f) => !f.props.template);
  assert.deepEqual(example.props.values.reporter, ["cleo"]);
  assert.deepEqual(example.props.values.since, { start: "2026-03-05" });
  for (const view of bugs.props.views) assert.equal(view.template, report.id);
  // The next one gets the next number.
  const { files: rows } = await done(
    "POST",
    `/${bugs.id}/database/rows`,
    "cleo",
    { rows: [{ title: "Second" }], template: report.id },
  );
  assert.equal(rows[0].props.number, 2);
});

test("every template that comes with HQ can be used, and is what it says", async () => {
  assert.equal((await ask("GET", "/templates")).status, 401);
  assert.equal((await ask("POST", "/templates", null, {})).status, 401);
  const { templates } = await done("GET", "/templates", "ben");
  assert.equal(templates.length, 8);
  for (const { id, title, about, icon, cover, kind } of templates) {
    assert.ok(title && about && icon, id);
    // A database shows no cover, so its card promised one that nobody got.
    assert.equal(Boolean(cover), kind === "page", id);
    const parts = readyParts(id);
    const ids = new Set(parts.map((p) => p.id));
    const page = kind === "page" ? (await parts[0].read()).doc : null;
    if (page) {
      const text = pageToMarkdown(page);
      for (const [, shown] of text.matchAll(/::database\{id="([^"]+)"/g))
        assert.ok(ids.has(shown), `${id} shows ${shown}`);
      // A block or a list that is written wrong would show as text.
      const wrong = /"text":"(?:[^"]*:::|\s*(?:-|\d+\.)\s*(?:"|\\n))[^"]*/g;
      assert.equal(JSON.stringify(page).match(wrong), null, id);
    }
    const made = await use("ben", id);
    assert.equal(made.title, title);
    const all = [made, ...(await inside("ben", made))];
    for (const f of all) {
      const said = JSON.stringify(f) + (await markdown("ben", f));
      assert.equal(said.includes("ready-"), false, `${id}: ${f.title}`);
    }
  }
  const [notes] = readyTemplates();
  assert.ok(notes.lines.some((line) => line.look === "heading"));
  // They are nowhere until someone uses one.
  await clearFiles(hq.db);
  assert.deepEqual(await list("ben"), []);
});
