import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, test } from "node:test";
import { urlWithinBase } from "../workflows/connectors/http.mjs";
import { conditionsMet, render } from "../workflows/expressions.mjs";
import { startServer } from "./helpers.mjs";

/** Stands in for GitHub, HubSpot and any other outside service. */
const outside = { calls: [], respond: () => ({ status: 200, body: {} }) };
const realFetch = globalThis.fetch;
let hq;

before(async () => {
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("http://127.0.0.1")) return realFetch(url, init);
    const call = {
      url: String(url),
      method: init.method,
      headers: init.headers,
      body: init.body ? JSON.parse(init.body) : null,
    };
    outside.calls.push(call);
    const { status, body } = outside.respond(call);
    return new Response(JSON.stringify(body), { status });
  };
  hq = await startServer();
});
after(async () => {
  await hq.close();
  globalThis.fetch = realFetch;
});

const api = async (method, path, as, body) => {
  const res = await hq.call(method, `/workflows${path}`, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const settle = () => hq.server.workflows.engine.idle();
const message = (input = {}) => ({
  id: "say",
  connectorId: "hq",
  action: "post_message",
  input: { channelId: "bugs", text: "hi", ...input },
});
const onMessage = (contains) => ({
  connectorId: "hq",
  type: "message.posted",
  config: { channelId: "bugs", contains },
});

test("templates look values up and never run code", () => {
  const context = { trigger: { n: 4, a: { b: "x" } } };
  assert.equal(render("{{trigger.n}}", context), 4);
  assert.equal(render("#{{ trigger.n }} {{trigger.a.b}}", context), "#4 x");
  assert.equal(render("{{trigger.missing}}!", context), "!");
  assert.equal(render("{{trigger.constructor}}", context), "");
  assert.ok(
    conditionsMet(
      [{ left: "{{trigger.a.b}}", op: "equals", right: "X" }],
      context,
    ),
  );
});

test("HTTP requests cannot leave the connection's address", () => {
  const base = "https://api.example.com/v1";
  assert.equal(urlWithinBase(base, "/things?a=1"), `${base}/things?a=1`);
  for (const path of ["https://evil.example/", "../v2", "//evil.example/x"]) {
    const result = (() => {
      try {
        return urlWithinBase(base, path);
      } catch {
        return null;
      }
    })();
    assert.ok(result === null || result.startsWith(`${base}/`), path);
  }
});

test("the bug tracker files, tracks and closes a bug with GitHub", async () => {
  outside.respond = (call) =>
    call.method === "POST"
      ? {
          status: 201,
          body: { number: 7, html_url: "https://github.com/acme/app/issues/7" },
        }
      : { status: 200, body: { number: 7, html_url: "u" } };
  const { connection, webhookSecret } = await api(
    "POST",
    "/connections",
    "ana",
    {
      connectorId: "github",
      name: "Acme",
      secret: "test-token-123",
    },
  );
  const { list, workflows } = await api(
    "POST",
    "/templates/bug-tracker",
    "ana",
    {
      channelId: "bugs",
      connectionId: connection.id,
      repo: "acme/app",
    },
  );
  const form = workflows.find((w) => w.name === "Bug request form");
  await api("POST", `/item/${form.id}/submit`, "ben", {
    values: {
      request: "Save fails",
      platform: "Desktop app",
      source: "Internal",
      priority: "High",
      customerEmail: "customer@example.test",
      details: "Steps",
    },
  });
  await settle();

  // GitHub was asked about the token first, when it was connected.
  const [check, create] = outside.calls;
  assert.equal(check.url, "https://api.github.com/user");
  assert.equal(create.url, "https://api.github.com/repos/acme/app/issues");
  assert.equal(create.headers.Authorization, "Bearer test-token-123");
  assert.equal(create.body.title, "[Live Bug] Save fails");
  assert.match(create.body.body, /Submitted by:\*\* ben/);
  assert.doesNotMatch(create.body.body, /customer@example\.test/);

  const item = async () =>
    (await api("GET", `/lists/${list.id}/items`, "ben")).items[0];
  assert.equal((await item()).values.status, "Ticket created");
  assert.equal((await item()).values.issueNumber, "7");
  const row = await hq.db.getMessage((await item()).values.messageId);
  assert.match(row.replies_json, /issues\/7/);

  // GitHub reports the close, once genuinely and once as a repeat.
  const raw = JSON.stringify({
    action: "closed",
    repository: { full_name: "acme/app" },
    sender: { login: "dev" },
    issue: {
      number: 7,
      title: "x",
      state: "closed",
      html_url: "https://github.com/acme/app/issues/7",
    },
  });
  const deliver = (secret) =>
    hq.call(
      "POST",
      new URL(connection.webhookUrl).pathname.replace("/api/v1", ""),
      {
        raw,
        headers: {
          "x-github-event": "issues",
          "x-github-delivery": "d-1",
          "x-hub-signature-256": `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}`,
        },
      },
    );
  assert.equal((await deliver("wrong")).status, 401);
  assert.equal((await item()).values.status, "Ticket created");
  assert.equal((await deliver(webhookSecret)).status, 202);
  assert.equal((await deliver(webhookSecret)).status, 202);
  await settle();
  assert.equal((await item()).values.status, "Done");
  const closed = workflows.find((w) => w.name === "Issue closed");
  assert.equal(
    (await api("GET", `/item/${closed.id}/runs`, "ana")).runs.length,
    1,
  );
});

test("a stopped run continues without repeating finished steps", async () => {
  const { connection } = await api("POST", "/connections", "ana", {
    connectorId: "http",
    config: { baseUrl: "https://api.example.com" },
    secret: "k-123456",
  });
  const { workflow } = await api("POST", "/save", "ana", {
    name: "Tell the API",
    channelId: "bugs",
    definition: {
      trigger: onMessage("deploy"),
      steps: [
        message({ text: "told" }),
        {
          id: "call",
          connectorId: "http",
          connectionId: connection.id,
          action: "request",
          input: {
            method: "POST",
            path: "/x",
            body: { t: "{{trigger.text}}" },
          },
        },
      ],
    },
  });
  outside.respond = () => ({ status: 500, body: { message: "down" } });
  await hq.call("POST", "/messages", {
    as: "ben",
    body: {
      threadKey: "bugs",
      message: { id: "m1", author: "ben", text: "deploy now" },
    },
  });
  await settle();
  const runs = async () =>
    (await api("GET", `/item/${workflow.id}/runs`, "ana")).runs;
  const [failed] = await runs();
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /answered 500: down/);

  outside.respond = () => ({ status: 200, body: {} });
  await api("POST", `/runs/${failed.id}`, "ana");
  await settle();
  assert.equal((await runs())[0].status, "done");
  assert.equal(outside.calls.at(-1).body.t, "deploy now");
  const told = await hq.db.queryAll(
    "SELECT id FROM messages WHERE author = 'Tell the API'",
  );
  assert.equal(told.length, 1);
});

test("private channels stay private to workflows and people", async () => {
  const refused = await hq.call("POST", "/workflows/save", {
    as: "ben",
    body: {
      name: "Peek",
      channelId: "secret",
      definition: { trigger: onMessage(), steps: [message()] },
    },
  });
  assert.equal(refused.status, 404);

  // Ben can save this, but it runs as him, so posting to #secret fails.
  const { workflow } = await api("POST", "/save", "ben", {
    name: "Sneak",
    channelId: "bugs",
    definition: {
      trigger: onMessage("sneak"),
      steps: [message({ channelId: "secret" })],
    },
  });
  await hq.call("POST", "/messages", {
    as: "ben",
    body: {
      threadKey: "bugs",
      message: { id: "m2", author: "ben", text: "sneak" },
    },
  });
  await settle();
  const { runs } = await api("GET", `/item/${workflow.id}/runs`, "ben");
  assert.equal(runs[0].status, "failed");
  assert.equal(
    (
      await hq.db.queryAll(
        "SELECT id FROM messages WHERE thread_key = 'secret'",
      )
    ).length,
    0,
  );
});

test("workflows that set each other off are stopped", async () => {
  const { list } = await api("POST", "/lists", "ana", {
    name: "Loop",
    channelId: "bugs",
    fields: [{ key: "n", label: "N", type: "text" }],
  });
  await api("POST", "/save", "ana", {
    name: "Loop",
    channelId: "bugs",
    definition: {
      trigger: {
        connectorId: "hq",
        type: "item.created",
        config: { listId: list.id },
      },
      steps: [
        {
          id: "again",
          connectorId: "hq",
          action: "create_item",
          input: { listId: list.id, values: { n: "x" } },
        },
      ],
    },
  });
  await api("POST", `/lists/${list.id}/items`, "ana", { values: { n: "1" } });
  await settle();
  const { items } = await api("GET", `/lists/${list.id}/items`, "ana");
  assert.ok(items.length > 1 && items.length < 10, String(items.length));
});

test("agents get the same tools and the same limits", async () => {
  const rpc = async (as, name, args) =>
    (
      await hq.call("POST", "/mcp", {
        as,
        body: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        },
      })
    ).body;
  const described = await rpc("ben", "describe_workflow_tools", {});
  assert.doesNotMatch(JSON.stringify(described), /test-token-123/);
  const bad = await rpc("ben", "save_workflow", {
    name: "Bad",
    channelId: "bugs",
    definition: {
      trigger: { connectorId: "hq", type: "nope" },
      steps: [message()],
    },
  });
  assert.match(bad.error.message, /form\.submitted/);
});

test("a schedule fires once a minute, in UTC", async () => {
  const { workflow } = await api("POST", "/save", "ana", {
    name: "Daily",
    channelId: "bugs",
    definition: {
      trigger: {
        connectorId: "hq",
        type: "schedule",
        config: { cron: "30 14 * * *" },
      },
      steps: [message()],
    },
  });
  const { engine } = hq.server.workflows;
  await engine.tick(new Date("2027-01-05T14:30:05Z"));
  await engine.tick(new Date("2027-01-05T14:30:35Z"));
  await engine.tick(new Date("2027-01-05T15:30:05Z"));
  await settle();
  const { runs } = await api("GET", `/item/${workflow.id}/runs`, "ana");
  assert.equal(runs.length, 1);

  // One saved before schedules were checked can still be turned off.
  await hq.db.exec(
    "UPDATE wf_workflows SET definition_json = REPLACE(definition_json, '30 14', '30 8-24') WHERE id = ?",
    [workflow.id],
  );
  const off = await api("POST", "/save", "ana", {
    id: workflow.id,
    enabled: false,
  });
  assert.equal(off.workflow.enabled, false);
  const on = await hq.call("POST", "/workflows/save", {
    as: "ana",
    body: { id: workflow.id, enabled: true },
  });
  assert.equal(on.status, 400);
});
