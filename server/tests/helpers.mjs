import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UnifiedDbAdapter } from "../db/adapter.mjs";
import { createHqServer } from "../hq-server.mjs";

const person = (id) => ({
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

/** A real server on a temporary SQLite database, with sign-in enforced. */
export async function startServer(options = {}) {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hq-test-"));
  const db = new UnifiedDbAdapter({
    sqlitePath: path.join(dataRoot, "hq.db"),
  });
  await db.init();
  await db.upsertUser(person("ana"));
  await db.upsertUser(person("ben"));
  await db.upsertChannel(channel("bugs"));
  await db.upsertChannel(channel("secret", ["ana"]));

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

  return {
    db,
    server,
    call,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
      fs.rmSync(dataRoot, { recursive: true, force: true });
    },
  };
}
