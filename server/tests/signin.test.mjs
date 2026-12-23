import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startServer } from "./helpers.mjs";

const DOMAIN = "bolsterbuilt.com";
let hq;
let profile;
before(async () => {
  process.env.GOOGLE_OAUTH_CLIENT_ID = "test-client";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "test-value";
  hq = await startServer({
    fetchImpl: async (url) =>
      Response.json(
        String(url).includes("token") ? { access_token: "t" } : profile,
      ),
  });
});
after(async () => {
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  await hq.db.exec("DELETE FROM sso_identities");
  await hq.close();
});

/** Signs in with Google and returns where the browser is sent. */
async function signIn(name, returnTo = "") {
  profile = {
    sub: `google-${name}`,
    email: `${name}@${DOMAIN}`,
    email_verified: true,
    name,
    hd: DOMAIN,
  };
  const go = (path) => fetch(`${hq.base}${path}`, { redirect: "manual" });
  const start = await go(
    `/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`,
  );
  const google = new URL(start.headers.get("location"));
  const state = google.searchParams.get("state");
  const back = await go(`/auth/google/callback?code=c&state=${state}`);
  return back.headers.get("location");
}
async function whoIs(location) {
  const token = decodeURIComponent(location.split("#sso_token=")[1] ?? "");
  assert.ok(token, location);
  hq.tokens.google = token;
  return (await hq.call("GET", "/auth/me", { as: "google" })).body.user;
}
let count = 0;
const change = (as, body) =>
  hq.call("POST", "/workspace/changes", {
    as,
    body: { change: { id: `si-${process.pid}-${count++}`, ...body } },
  });
const addPerson = (key, value) =>
  change("ana", {
    collection: "people",
    key,
    op: "create",
    value: { name: key, email: "", ...value },
  });

test("someone new can sign in and is in every open channel", async () => {
  const ana = await hq.listen("ana");
  const user = await whoIs(await signIn("nora"));
  assert.equal(user.id, "nora");
  // Others hear what the new person may do, not only that they are here.
  const joined = (await ana.stop())
    .split("\n")
    .find((line) => line.includes("mods.build") && line.includes('"nora"'));
  assert.ok(joined);
  assert.equal((await whoIs(await signIn("nora"))).id, "nora");
  assert.ok((await hq.db.getChannel("bugs")).memberIds.includes("nora"));
});

test("a new person whose handle is taken still gets an account", async () => {
  await addPerson("kim-1", { handle: "@kim" });
  const user = await whoIs(await signIn("kim"));
  assert.match(user.id, /^kim-/);
  assert.notEqual(user.id, "kim-1");
});

test("a removed person is not signed in as the next one of that name", async () => {
  await whoIs(await signIn("sam"));
  await change("ana", { collection: "people", key: "sam", op: "delete" });
  await addPerson("sam-1", { handle: "@sam", name: "sam" });
  assert.notEqual((await whoIs(await signIn("sam"))).id, "sam-1");
});

test("nobody can be added with another person's name as handle", async () => {
  assert.equal((await addPerson("odd", { handle: "nora" })).status, 409);
  assert.equal((await addPerson("odd", { handle: "@Nora" })).status, 409);
});

test("a session is only handed to HQ itself", async () => {
  const own = new URL(hq.base).origin;
  for (const site of [
    "https://evil.example",
    `${own}@evil.example`,
    "http://localhost.evil.example",
    "javascript:alert(1)",
  ]) {
    const location = await signIn("nora", site);
    assert.equal(new URL(location).origin, own, site);
  }
  assert.ok(
    (await signIn("nora", "tauri://localhost")).startsWith(
      "tauri://localhost/#sso_token=",
    ),
  );
});
