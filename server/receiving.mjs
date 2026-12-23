import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MEMORY_LIMIT } from "./memoryLimit.mjs";

/* What a browser sends is kept in memory up to this size. */
const SMALL = 4 * 1024 * 1024;

const MB = 1024 * 1024;
const tooMuch = (limit) =>
  Object.assign(
    new Error(`HQ takes at most ${limit / MB} MB at once, and that is more`),
    { statusCode: 413 },
  );

/** Takes in what is sent: in memory, or in a file at `path` when it is large. */
function takeIn(req, limit, path) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let file = null;
    const spill = () => {
      file = fs.createWriteStream(path);
      file.on("error", (err) => {
        reject(err);
        req.resume();
      });
      file.on("drain", () => req.resume());
      for (const chunk of chunks.splice(0)) file.write(chunk);
    };
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > limit) {
        // The rest comes in and is thrown away, because a browser reads no answer
        // before it has sent everything. Cutting it off looked like a lost connection,
        // and it sent the same again and again.
        chunks.length = 0;
        file?.destroy();
        return reject(tooMuch(limit));
      }
      if (!file && total > SMALL) spill();
      if (!file) chunks.push(chunk);
      else if (!file.destroyed && !file.write(chunk)) req.pause();
    });
    req.on("end", () => {
      if (file) file.end(() => resolve({ size: total, data: null }));
      else resolve({ size: total, data: Buffer.concat(chunks) });
    });
    req.on("error", (err) => {
      file?.destroy();
      reject(err);
    });
  });
}

/** One buffer of just that size. Reading a file as it comes takes twice as much. */
async function readWhole(path, size) {
  const data = Buffer.allocUnsafeSlow(size);
  const handle = await fs.promises.open(path);
  try {
    for (let at = 0; at < size; ) {
      const { bytesRead } = await handle.read(data, at, size - at, at);
      if (bytesRead === 0) throw new Error("A part of the upload is missing");
      at += bytesRead;
    }
  } finally {
    await handle.close();
  }
  return data;
}

/**
 * Takes large uploads without running out of memory.
 *
 * Saving a file needs all of it in memory, for the seconds that takes. Sending it can
 * take many minutes. So until it is there it goes to the disk, and only as many are
 * saved at the same moment as there is room for. The others wait for their turn. Three
 * people who each sent a film of 200 MB used to stop HQ for everyone.
 *
 * @param most how many bytes of large uploads may be in memory. One that is larger than
 *   that is saved when it is alone.
 */
export function createReceiving({
  dir = os.tmpdir(),
  most = MEMORY_LIMIT / 5,
} = {}) {
  let inUse = 0;
  const waiting = [];
  const next = () => {
    while (
      waiting.length > 0 &&
      (inUse === 0 || inUse + waiting[0].size <= most)
    ) {
      const { size, start } = waiting.shift();
      inUse += size;
      start();
    }
  };

  return {
    /** For one request. `done` has to follow once nothing needs its bytes any more. */
    from(req) {
      let held = 0;
      return {
        async bytes(limit) {
          const file = path.join(dir, `hq-upload-${crypto.randomUUID()}`);
          try {
            const { size, data } = await takeIn(req, limit, file);
            if (data) return data;
            await new Promise((start) => {
              waiting.push({ size, start });
              next();
            });
            held += size;
            return await readWhole(file, size);
          } finally {
            await fs.promises.rm(file, { force: true });
          }
        },
        done() {
          inUse -= held;
          held = 0;
          next();
        },
      };
    },
  };
}
