import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { startServer } from "./helpers.mjs";

/* Who may do what in "Needs you", approvals, Marketing and its addresses that need no
   sign-in. Ana is admin, Ben is not, and neither reports to the other. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());

const ask = async (more) =>
  (
    await hq.call("POST", "/needs-you", {
      as: "ben",
      body: { title: "Send it", toolName: "send_email", ...more },
    })
  ).body.item.id;
const decide = (id, as) =>
  hq.call("POST", `/needs-you/${id}/decide`, {
    as,
    body: { decision: "approve" },
  });
const newHub = async (as = "ana") =>
  (await hq.call("POST", "/marketing", { as, body: { name: "Growth" } })).body
    .hub;

test("only an admin changes what needs approval and what goes in the Brain", async () => {
  for (const [method, path, body] of [
    ["PUT", "/governance/policy", { tier: "external", mode: "auto" }],
    ["POST", "/governance/grants", { scope: "#bugs", toolName: "send_email" }],
    ["DELETE", "/governance/grants/any", undefined],
    ["PUT", "/governance/brain-sync", { appId: "github", enabled: true }],
    ["POST", "/governance/websites", { url: "https://example.com" }],
  ]) {
    const by = async (as) => (await hq.call(method, path, { as, body })).status;
    assert.equal(await by("ben"), 403, path);
    assert.equal(await by("ana"), 200, path);
  }
});

test("whoever it is for decides, or an admin, and only once", async () => {
  const forBen = await ask({ originAgentId: "ben" });
  const forAna = await ask({ originAgentId: "ana" });
  assert.equal((await decide(forAna, "ben")).status, 403);
  assert.equal((await decide(forBen, "ben")).status, 200);
  assert.equal((await decide(forBen, "ben")).status, 409);
  assert.equal((await decide(forAna, "ana")).status, 200);
  assert.equal((await decide("nothing", "ben")).status, 404);
});

test("only an admin approves a payment, also when it is for someone else", async () => {
  const id = await ask({ originAgentId: "ben", toolName: "stripe_refund" });
  assert.equal((await decide(id, "ben")).status, 403);
  assert.equal((await decide(id, "ana")).status, 200);
});

test("revenue that Stripe did not sign is refused", async () => {
  const { id, partners } = await newHub();
  const { status } = await hq.call("POST", "/marketing/webhooks/stripe", {
    body: {
      id: "evt_1",
      type: "invoice.paid",
      data: {
        object: {
          amount_paid: 900_000,
          metadata: { hub_id: id, ref_code: partners[0].code },
        },
      },
    },
  });
  assert.equal(status, 400);
  const { hub } = (await hq.call("GET", `/marketing/${id}`, { as: "ana" }))
    .body;
  assert.deepEqual(hub.partners, partners);
});

test("what a link says is not run as a part of HQ", async () => {
  const res = await fetch(
    `${hq.base}/marketing/oauth/callback?error=${encodeURIComponent("<script>1</script>")}`,
  );
  assert.doesNotMatch(await res.text(), /<script>/);
});

test("a drawing that someone uploaded cannot run a script", async () => {
  const { id, creatives } = await newHub();
  const { body } = await hq.call(
    "POST",
    `/marketing/${id}/creatives/${creatives[0].id}/media`,
    {
      as: "ana",
      body: {
        filename: "a.svg",
        mimeType: "image/svg+xml",
        dataBase64: Buffer.from("<svg/>").toString("base64"),
      },
    },
  );
  const res = await fetch(new URL(body.media.url, hq.base));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-security-policy"), /sandbox/);
});

test("an ad's address cannot make HQ read its own network", async () => {
  let asked = 0;
  const inside = http.createServer((_req, res) => {
    asked += 1;
    res.end("<title>Secret</title>");
  });
  await new Promise((resolve) => inside.listen(0, "127.0.0.1", resolve));
  const { id } = await newHub();
  const { body } = await hq.call("POST", `/marketing/${id}/swipes/import-url`, {
    as: "ana",
    body: { url: `http://127.0.0.1:${inside.address().port}/` },
  });
  inside.close();
  assert.equal(asked, 0);
  assert.doesNotMatch(JSON.stringify(body.swipe), /Secret/);
});

test("a private marketing hub is only its owner's", async () => {
  const { hub } = (
    await hq.call("POST", "/marketing", {
      as: "ana",
      body: { name: "Mine", visibility: "private" },
    })
  ).body;
  assert.equal(
    (await hq.call("GET", `/marketing/${hub.id}`, { as: "ben" })).status,
    404,
  );
});
