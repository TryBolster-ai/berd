import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const files = async (method, route, as, body) => {
  const res = await hq.call(method, `/files${route}`, { as, body });
  assert.equal(res.status, 200, `${method} ${route}: ${res.body?.error}`);
  return res.body;
};
const create = async (as, input) =>
  (await files("POST", "", as, { kind: "page", ...input })).file;
const linkedFrom = async (as, id) =>
  (await files("GET", `/${id}/links`, as)).pages;
const mentions = async (as) =>
  (await files("GET", "/inbox", as)).notices.filter(
    (n) => n.kind === "mention" && !n.readAt,
  );
/** As if someone typed it. */
const write = async (as, id, markdown) => {
  const { markdownToPage } = await import("../shared/page/format.mjs");
  await hq.server.files.pages.replace(as, id, markdownToPage(markdown), {
    kind: "edit",
  });
};

test("a file says which pages point to it, except those someone may not open", async () => {
  const target = await create("ana", { title: "Prices" });
  const link = `See [@Prices](mention:file/${target.id})`;
  const open = await create("ana", { title: "Plan", markdown: link });
  const secret = await create("ana", {
    title: "Secret plan",
    markdown: `::page{id="${target.id}"}`,
    access: "private",
  });
  assert.deepEqual(
    (await linkedFrom("ana", target.id)).sort(),
    [open.id, secret.id].sort(),
  );
  assert.deepEqual(await linkedFrom("ben", target.id), [open.id]);
  await write("ana", open.id, "Nothing here");
  assert.deepEqual(await linkedFrom("ben", target.id), []);
  // An ordinary link that was copied from HQ counts too.
  await write(
    "ana",
    open.id,
    `See [the list](https://hq.example.com/#file=${target.id}&at=b1)`,
  );
  assert.deepEqual(await linkedFrom("ben", target.id), [open.id]);
});

test("someone mentioned in a page hears of it once, with the words around it", async () => {
  await files("POST", "/inbox", "ben");
  const page = await create("ana", { title: "Notes" });
  const line = "Can [@Ben](mention:person/ben) call them?";
  await write("ana", page.id, line);
  const [notice, ...more] = await mentions("ben");
  assert.equal(more.length, 0);
  assert.equal(notice.fromId, "ana");
  assert.equal(notice.detail.text, "Can @Ben call them?");
  assert.ok(notice.detail.blockId);

  const text = (await files("GET", `/${page.id}/content`, "ana")).doc;
  await write("ana", page.id, "Gone");
  await hq.server.files.pages.replace("ana", page.id, text, { kind: "edit" });
  assert.equal((await mentions("ben")).length, 1, "undoing tells nobody again");

  await files("POST", `/${page.id}/copy`, "ana", {});
  assert.equal((await mentions("ben")).length, 1, "nor does a copy");
});

test("nobody hears of a page they may not open", async () => {
  await files("POST", "/inbox", "ben");
  const page = await create("ana", { access: "private" });
  await write("ana", page.id, "[@Ben](mention:person/ben)");
  assert.deepEqual(await mentions("ben"), []);
});

test("a picture in a page is for whoever can open the page, and is copied with it", async () => {
  const page = await create("ana", { title: "Trip", access: "private" });
  const res = await hq.call(
    "POST",
    `/files/upload?name=beach.png&parentId=${page.id}&inPage=1`,
    { as: "ana", raw: "png" },
  );
  const picture = res.body.file;
  assert.equal(picture.props.inPage, true);
  const canOpen = async (as, id) =>
    (await hq.call("GET", `/files/${id}`, { as })).status === 200;
  assert.equal(await canOpen("ben", picture.id), false);
  await files("POST", `/${page.id}/people`, "ana", {
    people: { ben: "viewer" },
  });
  assert.equal(await canOpen("ben", picture.id), true);

  await write("ana", page.id, `![Beach](hq-file:${picture.id})`);
  const copy = (await files("POST", `/${page.id}/copy`, "ana", {})).file;
  const { markdown } = await files("GET", `/${copy.id}/markdown`, "ana");
  const copied = /hq-file:([\w-]+)/.exec(markdown)[1];
  assert.notEqual(copied, picture.id);
  assert.equal(
    (await files("GET", `/${copied}`, "ana")).file.parentId,
    copy.id,
  );
});

test("an imported page gets the real ids of what it links to", async () => {
  const page = await create("ana", {
    title: "Home",
    markdown: 'See [@Plan](mention:file/import-1).\n\n::page{id="import-1"}',
  });
  const plan = await create("ana", { title: "Plan" });
  const ids = { "import-1": plan.id, "import-2": "not used" };
  await files("POST", `/${page.id}/repoint`, "ana", { ids });
  const { markdown } = await files("GET", `/${page.id}/markdown`, "ana");
  assert.equal(
    markdown.trim(),
    `See [@Plan](mention:file/${plan.id}).\n\n::page{id="${plan.id}"}`,
  );
  assert.deepEqual(await linkedFrom("ana", plan.id), [page.id]);
});

test("only someone who may edit a page can repair its links", async () => {
  const page = await create("ana", { title: "Mine", access: "private" });
  const { status } = await hq.call("POST", `/files/${page.id}/repoint`, {
    as: "ben",
    body: { ids: { a: "b" } },
  });
  assert.equal(status, 404);
});
