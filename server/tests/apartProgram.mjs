/* What apart.mjs starts: HQ with sign-in, without what works by the clock. Set up by
   the same variables as the real one. With HQ_NEW_PEOPLE it begins with nothing but
   them, and says their tokens. */
import path from "node:path";
import { ensureAdmin } from "../auth/permissions.mjs";
import { UnifiedDbAdapter } from "../db/adapter.mjs";
import { createHqServer } from "../hq-server.mjs";
import { clearFiles, person } from "./helpers.mjs";

const { env } = process;
const dataRoot = env.BOLSTER_HQ_DATA_DIR;
const db = new UnifiedDbAdapter({
  databaseUrl: env.DATABASE_URL,
  sqlitePath: path.join(dataRoot, "bolster-hq.db"),
});
await db.init();

const tokens = {};
if (env.HQ_NEW_PEOPLE) {
  await clearFiles(db);
  await db.exec("DELETE FROM brain_docs");
  for (const id of env.HQ_NEW_PEOPLE.split(",")) {
    await db.upsertUser(person(id));
    tokens[id] = (await db.createAuthSession(id)).token;
  }
  await ensureAdmin(db);
}

const server = createHqServer(db, {
  dataRoot,
  requireAuth: true,
  disableScheduler: true,
});
void server.files.start().catch((err) => console.error("[files]", err.message));
process.once("SIGTERM", () => {
  void server.files.stop().finally(() => process.exit(0));
});
server.listen(Number(env.BOLSTER_HQ_PORT), "127.0.0.1", () =>
  console.log(JSON.stringify(tokens)),
);
