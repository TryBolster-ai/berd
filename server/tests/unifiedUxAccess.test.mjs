import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startServer } from "./helpers.mjs";

/* Who may do what in "Needs you" and approvals. Ana is admin, Ben is not, and neither
   reports to the other. Marketing has tests of its own. */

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

test("what somebody is asked comes up on open pages, without what it says", async () => {
  const ear = await hq.listen("ana");
  const id = await ask({ title: "Mail the board" });
  await ear.until(/needs_you_updated/);
  await hq.call("PUT", "/governance/policy", {
    as: "ana",
    body: { tier: "external", mode: "ask" },
  });
  await ear.until(/governance_updated/);
  const heard = await ear.stop();
  assert.match(heard, /needs_you_updated/);
  assert.match(heard, /governance_updated/);
  assert.doesNotMatch(heard, /Mail the board/);
  assert.equal((await decide(id, "ana")).status, 200);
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
