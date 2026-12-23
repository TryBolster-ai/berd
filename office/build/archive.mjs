import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as wait } from "node:timers/promises";

/* The archives are hundreds of megabytes from a server of others, and every release needs
   them. A connection that breaks off, or a server that is busy, is tried again and goes on
   from where it was. It used to stop the release. */
const TRIES = 6;
const PAUSE_MS = 5_000;

/** Nothing that another try could change. */
class Refused extends Error {}

/** Gets a program into the cache, unless it is there. A copy in the cache is checked as
    well, as it may be half a file from a build that was stopped. */
export async function fetchArchive(
  { file, url, size, sha256 },
  cacheDir,
  { pauseMs = PAUSE_MS } = {},
) {
  const target = path.join(cacheDir, file);
  if (fs.existsSync(target)) {
    const problem = await problemWith(target, { size, sha256 });
    if (!problem) return target;
    console.log(`${file} in the cache is ${problem}. It is fetched again.`);
    fs.rmSync(target);
  }
  fs.mkdirSync(cacheDir, { recursive: true });
  console.log(`Fetching ${url} (${Math.round(size / 1e6)} MB)`);
  const part = `${target}.part`;
  fs.writeFileSync(part, "");
  for (let tries = 1; ; tries++)
    try {
      await receive({ url, size }, part);
      break;
    } catch (err) {
      if (err instanceof Refused || tries === TRIES) throw err;
      console.log(`${url} broke off: ${err.message}. Trying again.`);
      await wait(pauseMs * tries);
    }
  const problem = await problemWith(part, { size, sha256 });
  if (problem) {
    fs.rmSync(part);
    throw new Error(`${url} is ${problem}. Nothing was built.`);
  }
  fs.renameSync(part, target);
  return target;
}

/** Adds what is missing in `part`. */
async function receive({ url, size }, part) {
  let had = fs.statSync(part).size;
  const answer = await fetch(url, {
    headers: had ? { Range: `bytes=${had}-` } : {},
  });
  if (!answer.ok || !answer.body) {
    const isBusy = answer.status >= 500 || answer.status === 429;
    throw new (isBusy ? Error : Refused)(`${url} answered ${answer.status}`);
  }
  // It sends all of it again, whatever it was asked for.
  if (answer.status !== 206) had = 0;
  const limit = new Transform({
    transform(chunk, _encoding, next) {
      had += chunk.length;
      next(had > size ? new Refused(`${url} is too large`) : null, chunk);
    },
  });
  await pipeline(
    Readable.fromWeb(answer.body),
    limit,
    fs.createWriteStream(part, { flags: had ? "a" : "w" }),
  );
  if (had < size) throw new Error(`only ${had} of ${size} bytes came`);
}

async function problemWith(filePath, { size, sha256 }) {
  const has = fs.statSync(filePath).size;
  if (has !== size) return `${has} bytes and not ${size}`;
  const hash = createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest("hex") === sha256
    ? null
    : "not the expected file (sha256)";
}
