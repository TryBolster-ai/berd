import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { UnifiedDbAdapter } from "../db/adapter.mjs";
import { emptyDatabase } from "./emptyDatabase.mjs";

const PROGRAM = path.join(import.meta.dirname, "apartProgram.mjs");

const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/**
 * HQ as a program of its own, which can be killed in the middle of its work and
 * started again with what it had stored. The one of helpers.mjs is a part of the test,
 * where it can only end in good order.
 *
 * @param people their ids. The first one is the admin
 * @returns `db` to look at what is stored, and `brains` for the folder of the brains
 */
export async function startApart(people) {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hq-apart-"));
  // The same one every time, as browsers come back to the address they know.
  const port = await freePort();
  const env = {
    ...process.env,
    BOLSTER_HQ_PORT: String(port),
    BOLSTER_HQ_DATA_DIR: dataRoot,
    DATABASE_URL: process.env.HQ_TEST_DATABASE_URL ?? "",
  };
  let child = null;
  let log = "";

  /** Resolves with what it says once it listens. */
  const start = (more = {}) =>
    new Promise((resolve, reject) => {
      const one = spawn(process.execPath, ["--no-warnings", PROGRAM], {
        env: { ...env, ...more },
        stdio: ["ignore", "pipe", "pipe"],
      });
      child = one;
      const failed = () => reject(new Error(`HQ did not start:\n${log}`));
      one.once("exit", failed);
      one.stderr.on("data", (text) => {
        log += text;
      });
      one.stdout.once("data", (text) => {
        one.off("exit", failed);
        resolve(String(text));
      });
    });
  const end = async (signal) => {
    const one = child;
    child = null;
    if (!one || one.exitCode !== null || one.signalCode !== null) return;
    const ended = new Promise((resolve) => one.once("exit", resolve));
    one.kill(signal);
    await ended;
  };

  await emptyDatabase(env.DATABASE_URL);
  const tokens = JSON.parse(await start({ HQ_NEW_PEOPLE: people.join(",") }));
  const db = new UnifiedDbAdapter({
    databaseUrl: env.DATABASE_URL,
    sqlitePath: path.join(dataRoot, "bolster-hq.db"),
  });
  await db.init();
  return {
    db,
    tokens,
    url: `http://127.0.0.1:${port}`,
    brains: path.join(dataRoot, "brains"),
    /** What it complained about. */
    log: () => log,
    start: async () => {
      await start();
    },
    /** As when the computer it runs on goes off. */
    kill: () => end("SIGKILL"),
    /** As when a new version replaces it. */
    stop: () => end("SIGTERM"),
    async close() {
      await end("SIGKILL");
      await db.close();
      fs.rmSync(dataRoot, { recursive: true, force: true });
    },
  };
}
