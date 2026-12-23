import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UnifiedDbAdapter } from "../db/adapter.mjs";
import { ensureAdmin } from "../auth/permissions.mjs";
import { createHqServer } from "../hq-server.mjs";

export const person = (id) => ({
  id,
  name: id,
  handle: `@${id}`,
  email: `${id}@example.test`,
  role: "Member",
  initials: id.slice(0, 2).toUpperCase(),
  skin: "",
  hair: "",
  hairStyle: "short",
  shirt: "",
  activity: "",
  zone: "",
  x: 0,
  y: 0,
  online: false,
});

const channel = (id, memberIds) => ({
  id,
  name: id,
  desc: "",
  private: Boolean(memberIds),
  memberIds: memberIds ?? [],
  agentIds: [],
  unread: 0,
  linkedRepos: [],
  files: [],
  memory: [],
});

/** Files have a brain document or a person's name in common between tests. */
export async function clearFiles(db) {
  for (const table of [
    "hq_files",
    "hq_file_members",
    "hq_file_versions",
    "hq_page_docs",
    "hq_page_updates",
    "hq_brain_waiting",
    "hq_live_sessions",
    "hq_live_log",
  ])
    await db.exec(`DELETE FROM ${table}`);
}

/**
 * A real server with sign-in enforced, on a temporary SQLite database. Set
 * HQ_TEST_DATABASE_URL to an empty Postgres database to test what production runs,
 * never to a real one: messages and files in it are deleted.
 */
export async function startServer(options = {}) {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hq-test-"));
  const db = new UnifiedDbAdapter({
    databaseUrl: process.env.HQ_TEST_DATABASE_URL,
    sqlitePath: path.join(dataRoot, "hq.db"),
  });
  await db.init();
  // Test files share the Postgres database, and must not see each other's messages.
  await db.exec("DELETE FROM messages");
  await db.exec("DELETE FROM blob_objects");
  await db.exec("DELETE FROM brain_docs");
  await clearFiles(db);
  await db.exec("DELETE FROM removed_people");
  // Nor their people: a colleague one file made an admin, or invited, was still there
  // for the next one, which counts on Ana being the only admin.
  await db.exec("DELETE FROM users");
  await db.exec("DELETE FROM wf_claims").catch(() => {}); // not there on a first run
  await db.upsertUser(person("ana"));
  await db.upsertUser(person("ben"));
  await db.upsertChannel(channel("bugs"));
  await db.upsertChannel(channel("secret", ["ana"]));

  // Ana, who was added first.
  await ensureAdmin(db);

  const server = createHqServer(db, {
    dataRoot,
    requireAuth: true,
    disableScheduler: true,
    ...options,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const tokens = {
    ana: (await db.createAuthSession("ana")).token,
    ben: (await db.createAuthSession("ben")).token,
  };

  const call = async (method, route, { as, body, headers, raw } = {}) => {
    const res = await fetch(`${base}${route}`, {
      method,
      headers: {
        ...(as ? { Authorization: `Bearer ${tokens[as]}` } : {}),
        ...headers,
      },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  /** Everything one person's browser is told, until `stop`. */
  const listen = async (as) => {
    const abort = new AbortController();
    const res = await fetch(`${base}/events?token=${tokens[as]}`, {
      signal: abort.signal,
    });
    let text = "";
    let ended = false;
    const reading = (async () => {
      for await (const chunk of res.body.pipeThrough(new TextDecoderStream()))
        text += chunk;
      ended = true;
    })().catch(() => {});
    while (!text.includes("connected"))
      await new Promise((r) => setTimeout(r, 5));
    return {
      /** Whether the server ended it. */
      hasEnded: () => ended,
      async stop() {
        await new Promise((r) => setTimeout(r, 30));
        abort.abort();
        await reading;
        return text;
      },
    };
  };

  /** Someone besides Ana and Ben, signed in. */
  const join = async (id) => {
    await db.upsertUser(person(id));
    tokens[id] = (await db.createAuthSession(id)).token;
  };

  return {
    db,
    server,
    base,
    tokens,
    join,
    call,
    listen,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await server.files.stop();
      await db.close();
      fs.rmSync(dataRoot, { recursive: true, force: true });
    },
  };
}
