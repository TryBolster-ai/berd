import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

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
  const answer = await fetch(url);
  if (!answer.ok || !answer.body)
    throw new Error(`${url} answered ${answer.status}`);
  const part = `${target}.part`;
  let had = 0;
  const limit = new Transform({
    transform(chunk, _encoding, next) {
      had += chunk.length;
      next(
        had > size ? new Error(`${file} is larger than expected`) : null,
        chunk,
      );
    },
  });
  await pipeline(
    Readable.fromWeb(answer.body),
    limit,
    fs.createWriteStream(part),
  );
  const problem = await problemWith(part, { size, sha256 });
  if (problem) {
    fs.rmSync(part);
    throw new Error(`${url} is ${problem}. Nothing was built.`);
  }
  fs.renameSync(part, target);
  return target;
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
