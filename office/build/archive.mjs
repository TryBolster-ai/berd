import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

/** A few hundred megabytes from GitHub break off now and then, once after ten minutes of
    building an image. Then the rest is fetched, this often before the build gives up. */
const TRIES = 10;
const PAUSE_MS = 1_000;

/** Gets a program into the cache, unless it is there. A copy in the cache is checked as
    well, as it may be half a file from a build that was stopped. */
export async function fetchArchive({ file, url, size, sha256 }, cacheDir) {
  const target = path.join(cacheDir, file);
  if (fs.existsSync(target)) {
    const problem = await problemWith(target, { size, sha256 });
    if (!problem) return target;
    console.log(`${file} in the cache is ${problem}. It is fetched again.`);
    fs.rmSync(target);
  }
  fs.mkdirSync(cacheDir, { recursive: true });
  console.log(`Fetching ${url} (${Math.round(size / 1e6)} MB)`);
  // With the number of this build: two at once would write into one another's.
  const part = `${target}.${process.pid}.part`;
  fs.rmSync(part, { force: true });
  for (let tries = 1; ; tries++) {
    try {
      await fetchRest({ file, url, size }, part);
      break;
    } catch (err) {
      if (err instanceof Refused || tries >= TRIES) {
        fs.rmSync(part, { force: true });
        throw err;
      }
      console.log(`${file} broke off (${err.message}). It goes on from there.`);
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }
  const problem = await problemWith(part, { size, sha256 });
  if (problem) {
    fs.rmSync(part);
    throw new Error(`${url} is ${problem}. Nothing was built.`);
  }
  fs.renameSync(part, target);
  return target;
}

/** Asking again would bring the same. */
class Refused extends Error {}

/** Fetches what the part does not have yet. */
async function fetchRest({ file, url, size }, part) {
  let had = fs.existsSync(part) ? fs.statSync(part).size : 0;
  if (had === size) return;
  const answer = await fetch(url, {
    headers: had ? { Range: `bytes=${had}-` } : {},
  });
  if (!answer.ok || !answer.body) {
    const says = `${url} answered ${answer.status}`;
    throw answer.status >= 500 ? new Error(says) : new Refused(says);
  }
  // A server that cannot go on in the middle sends all of it again.
  const goesOn = answer.status === 206;
  if (!goesOn) had = 0;
  const limit = new Transform({
    transform(chunk, _encoding, next) {
      had += chunk.length;
      const isTooLarge = had > size;
      next(
        isTooLarge ? new Refused(`${file} is larger than expected`) : null,
        chunk,
      );
    },
  });
  await pipeline(
    Readable.fromWeb(answer.body),
    limit,
    fs.createWriteStream(part, { flags: goesOn ? "a" : "w" }),
  );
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
