import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { checkManifest } from "../mods/manifest.mjs";
import { startServer } from "./helpers.mjs";

/** Stands in for the model. Each call takes the next scripted answer. */
const model = { answers: [], requests: [] };
const realFetch = globalThis.fetch;
const realKey = process.env.ANTHROPIC_API_KEY;
let hq;

const sse = (text) =>
  [
    { type: "message_start", message: { usage: { input_tokens: 10 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text } },
    {
      type: "message_delta",
      delta: { stop_reason: "end_turn" },
      usage: { output_tokens: 5 },
    },
  ]
    .map((e) => `data: ${JSON.stringify(e)}\n\n`)
    .join("");

before(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("http://127.0.0.1")) return realFetch(url, init);
    model.requests.push(JSON.parse(init.body));
    // With no answer waiting it is the check before publishing, which finds nothing.
    return new Response(sse(model.answers.shift() ?? '{"findings":[]}'));
  };
  hq = await startServer();
  await hq.db.exec("UPDATE users SET permissions_json = ? WHERE id = 'ben'", [
    JSON.stringify(["mods.build", "mods.install"]),
  ]);
});
beforeEach(() => {
  model.answers = [];
  model.requests = [];
});
after(async () => {
  await hq.close();
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = realKey;
});

const api = async (method, path, as, body) => {
  const res = await hq.call(method, `/mods${path}`, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
/** The way the dialog does it: look at what the check found, then publish. */
const publish = async (as, id, body) => {
  await api("POST", `/${id}/review`, as, {});
  return api("POST", `/${id}/publish`, as, body);
};
const settings = (extra = {}) =>
  JSON.stringify({
    name: "Hello",
    permissions: [],
    inject: [{ anchor: "page.top", component: "Hello" }],
    ...extra,
  });
const CODE = `mod.component("Hello", () => () => h("p", {}, "Hi"));`;
const answer = (reply, s = settings(), code = CODE) =>
  `<reply>${reply}</reply>\n<settings>\n${s}\n</settings>\n<code>\n${code}\n</code>`;
const mine = async (as, id) =>
  (await api("GET", "", as)).mods.find((m) => m.id === id);

test("a change is a private draft until it is published, and can be undone", async () => {
  model.answers = [answer("Added a greeting.")];
  const { modId } = await api("POST", "/ask", "ana", { message: "Say hi" });
  await hq.server.mods.idle();

  const drafted = await mine("ana", modId);
  assert.equal(drafted.draft.name, "Hello");
  assert.equal(drafted.chat.at(-1).text, "Added a greeting.");
  assert.equal(await mine("ben", modId), undefined);
  // A retired model fails every call, so a change here should be deliberate.
  assert.equal(model.requests[0].model, "claude-opus-5-6");
  assert.equal(
    (await hq.call("POST", `/mods/${modId}/publish`, { as: "ben", body: {} }))
      .status,
    404,
  );

  await publish("ana", modId, {});
  assert.equal((await mine("ben", modId)).live.author, "ana");
  assert.equal((await mine("ana", modId)).draft, null);

  model.answers = [answer("Renamed it.", settings({ name: "Howdy" }))];
  await api("POST", "/ask", "ben", { modId, message: "Rename it" });
  await hq.server.mods.idle();
  assert.match(model.requests.at(-1).messages[0].content, /"name": "Hello"/);
  await publish("ben", modId, {});
  assert.equal((await mine("ana", modId)).live.manifest.name, "Howdy");
  await api("POST", `/${modId}/undo`, "ana", {});
  assert.equal((await mine("ana", modId)).live.manifest.name, "Hello");
});

test("the agent is shown its mistake and tries again", async () => {
  model.answers = [
    answer(
      "Done.",
      settings(),
      `mod.component("Hello", () => { hq.watch("tasks", {}, () => {}); return () => null; });`,
    ),
    answer("Done properly."),
  ];
  const { modId } = await api("POST", "/ask", "ana", { message: "x" });
  await hq.server.mods.idle();
  assert.equal(model.requests.length, 2);
  assert.match(
    model.requests[1].messages[0].content,
    /refused: The code needs "read:tasks"/,
  );
  assert.equal((await mine("ana", modId)).chat.at(-1).text, "Done properly.");
});

test("a request can add a workflow, which starts switched off", async () => {
  const workflow = {
    name: "Morning note",
    channelId: "bugs",
    definition: {
      trigger: {
        connectorId: "hq",
        type: "schedule",
        config: { cron: "0 9 * * *" },
      },
      steps: [
        {
          id: "say",
          connectorId: "hq",
          action: "post_message",
          input: { channelId: "bugs", text: "Morning" },
        },
      ],
    },
  };
  const block = (w) => `<workflow>\n${JSON.stringify(w)}\n</workflow>`;
  // The first answer has one good workflow and one bad. Neither may stay.
  model.answers = [
    `<reply>x</reply>\n${block(workflow)}\n${block({ ...workflow, name: "" })}`,
    `<reply>Turn it on in Workflows.</reply>\n${block(workflow)}`,
  ];
  await api("POST", "/ask", "ana", { message: "Post each morning" });
  await hq.server.mods.idle();
  const { body } = await hq.call("GET", "/workflows", { as: "ana" });
  assert.deepEqual(
    body.workflows.map((w) => [w.name, w.enabled]),
    [["Morning note", false]],
  );
});

test("publishing over a colleague's newer version asks first", async () => {
  const save = (as, modId, name) =>
    hq.server.mods.saveDraft(as, {
      modId,
      manifest: { ...JSON.parse(settings({ name })), code: CODE },
    });
  const { modId } = await save("ana", undefined, "One");
  await publish("ana", modId, {});
  await save("ana", modId, "Ana's");
  await save("ben", modId, "Ben's");
  await publish("ben", modId, {});
  const refused = await hq.call("POST", `/mods/${modId}/publish`, {
    as: "ana",
    body: {},
  });
  assert.equal(refused.status, 409);
  await publish("ana", modId, { replaceNewer: true });
  assert.equal((await mine("ben", modId)).live.manifest.name, "Ana's");
});

test("mods share what they store, and it goes when they do", async () => {
  const { modId } = await hq.server.mods.saveDraft("ana", {
    manifest: { ...JSON.parse(settings()), code: CODE },
  });
  await publish("ana", modId, {});
  await api("POST", `/${modId}/storage`, "ana", { key: "n", value: [1] });
  assert.deepEqual((await api("GET", `/${modId}/storage`, "ben")).values, {
    n: [1],
  });
  await api("DELETE", `/${modId}`, "ben");
  assert.equal(
    (
      await hq.db.queryAll("SELECT * FROM hq_mod_storage WHERE mod_id = ?", [
        modId,
      ])
    ).length,
    0,
  );
});

test("styles cannot load anything or leave their scope", () => {
  const css = (appCss) => () => checkManifest({ name: "x", appCss });
  for (const fine of [
    ':scope { --b-yellow: #0af; content: "}" }',
    `[data-part="main"] [class*='x'] [aria-selected="true" i], [disabled] {}`,
  ])
    assert.doesNotThrow(css(fine), fine);
  for (const bad of [
    "a { background: url(https://x.test) }",
    "a { background: URL('//x.test') }",
    'a { background: image-set("https://x.test" 1x) }',
    "a { background: \\75rl(https://x.test) }",
    '@import "https://x.test";',
    "} body { color: red",
    'a { content: "x }',
    "</style><script>",
    // What people type into HQ is in these.
    'main:has(input[value$="a"]) p {}',
    "[ VALUE ^= a ] {}",
    "[/**/value] {}",
    "[*|value] {}",
    "[title*=a] {}",
    "p { width: attr(value px) }",
  ])
    assert.throws(css(bad), bad);
});
