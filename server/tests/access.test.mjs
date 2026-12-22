import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());

test("signed-out callers get nothing but health and sign-in", async () => {
  const blocked = [
    ["GET", "/workspace"],
    ["PUT", "/workspace"],
    ["GET", "/db/stats"],
    ["GET", "/vault/secrets"],
    ["POST", "/vault/proxy"],
    ["POST", "/messages"],
    ["POST", "/users"],
    ["POST", "/mcp"],
    ["GET", "/blobs"],
    ["POST", "/webhooks/email/google"],
    ["GET", "/events"],
  ];
  for (const [method, route] of blocked) {
    const res = await hq.call(method, route, {
      body: method === "GET" ? undefined : {},
    });
    assert.equal(res.status, 401, `${method} ${route}`);
  }
  assert.equal((await hq.call("GET", "/health")).status, 200);
});

test("a password can only be set by its own signed-in user", async () => {
  const body = { userId: "ana", password: "long enough" };
  assert.equal(
    (await hq.call("POST", "/auth/set-password", { body })).status,
    401,
  );
  assert.equal(
    (await hq.call("POST", "/auth/set-password", { as: "ben", body })).status,
    403,
  );
  assert.equal(
    (await hq.call("POST", "/auth/set-password", { as: "ana", body })).status,
    200,
  );
});
