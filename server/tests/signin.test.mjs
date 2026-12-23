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
async function signIn(name, returnTo = "", startHeaders = {}) {
  profile = {
    sub: `google-${name}`,
    email: `${name}@${DOMAIN}`,
    email_verified: true,
    name,
    hd: DOMAIN,
  };
  const go = (path, headers = {}) =>
    fetch(`${hq.base}${path}`, { redirect: "manual", headers });
  const start = await go(
    `/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`,
    startHeaders,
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

test("a sign-in that ends after the person was removed is worth nothing", async () => {
  await addPerson("late", { handle: "@late" });
  const { token } = await hq.db.createAuthSession("late");
  hq.tokens.late = token;
  assert.equal(
    (await hq.call("GET", "/workspace", { as: "late" })).status,
    200,
  );
  await change("ana", { collection: "people", key: "late", op: "delete" });
  hq.tokens.late = (await hq.db.createAuthSession("late")).token;
  assert.equal(
    (await hq.call("GET", "/workspace", { as: "late" })).status,
    401,
  );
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
  // Whoever makes the link can also claim that HQ is somewhere else.
  process.env.PUBLIC_BASE_URL = "https://hq.example";
  try {
    const location = await signIn("nora", "https://evil.example", {
      "x-forwarded-host": "evil.example",
      "x-forwarded-proto": "https",
    });
    assert.equal(new URL(location).origin, "https://hq.example");
  } finally {
    delete process.env.PUBLIC_BASE_URL;
  }
  assert.ok(
    (await signIn("nora", "tauri://localhost")).startsWith(
      "tauri://localhost/#sso_token=",
    ),
  );
});

/** The desktop app starts, and its person goes through Google in the browser. */
async function fromDesktop(name) {
  const { authUrl, pollId } = (
    await hq.call("GET", "/auth/google/start?mode=desktop&format=json", {})
  ).body;
  const back = async (query) => {
    const state = new URL(authUrl).searchParams.get("state");
    const res = await fetch(
      `${hq.base}/auth/google/callback?${query}&state=${state}`,
      { redirect: "manual" },
    );
    return { res, html: await res.text() };
  };
  const poll = async () =>
    (await hq.call("GET", `/auth/google/poll?pollId=${pollId}`, {})).body;
  const press = (answer, allow) =>
    fetch(`${hq.base}/auth/google/desktop`, {
      method: "POST",
      body: new URLSearchParams({ answer, allow }),
    }).then((res) => res.text());
  profile = {
    sub: `google-${name}`,
    email: `${name}@${DOMAIN}`,
    email_verified: true,
    name,
    hd: DOMAIN,
  };
  return { back, poll, press };
}
const answerIn = (html) => html.match(/name="answer" value="([^"]+)"/)?.[1];

test("the desktop app gets a session only after the person agrees", async () => {
  const { back, poll, press } = await fromDesktop("dora");
  assert.deepEqual(await poll(), { status: "pending" });
  const { res, html } = await back("code=c&format=json");
  assert.match(res.headers.get("content-security-policy"), /frame-ancestors/);
  assert.match(html, /dora@bolsterbuilt.com/);
  // Whoever sent someone the Google link learns nothing yet.
  assert.deepEqual(await poll(), { status: "pending" });
  assert.ok(!html.includes("sso_token"));
  assert.match(await press("wrong", "yes"), /not signed in/);
  assert.deepEqual(await poll(), { status: "pending" });

  const answer = answerIn(html);
  assert.match(await press(answer, "yes"), /You are signed in/);
  const done = await poll();
  assert.equal(done.status, "complete");
  hq.tokens.google = done.token;
  const me = await hq.call("GET", "/auth/me", { as: "google" });
  assert.equal(me.body.user.id, "dora");
  // Handed over once.
  assert.deepEqual(await poll(), { status: "expired" });
  assert.match(await press(answer, "yes"), /not signed in/);
});

test("the desktop app hears when signing in did not work", async () => {
  const no = await fromDesktop("dan");
  await no.press(answerIn((await no.back("code=c")).html), "no");
  assert.match((await no.poll()).error, /cancelled in the browser/);

  const denied = await fromDesktop("dan");
  await denied.back("error=access_denied");
  assert.match((await denied.poll()).error, /cancelled in Google/);

  const outside = await fromDesktop("dan");
  profile = { ...profile, email: "dan@other.test", hd: "other.test" };
  const { res } = await outside.back("code=c");
  assert.match(res.headers.get("location"), /sso_error/);
  const refused = await outside.poll();
  assert.equal(refused.status, "error");
  assert.ok(refused.error);
});
