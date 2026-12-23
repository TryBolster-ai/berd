import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";

/* Compressed copies beside the files, made once here, because the server cannot take the
   time for it: the engine of the document editor is 20 MB of text, and 2.6 MB this way.
   server/staticFiles.mjs sends them to browsers that can read them, which is all of
   them. */

const brotli = promisify(zlib.brotliCompress);
const { BROTLI_PARAM_QUALITY, BROTLI_PARAM_LGWIN, BROTLI_PARAM_SIZE_HINT } =
  zlib.constants;

/** The kinds that server/staticFiles.mjs looks for a compressed copy of. */
const SHRINKS = new Set(
  ".html .js .mjs .css .json .svg .wasm .ttf .txt".split(" "),
);
const TOO_SMALL = 1_024;
const LARGE = 4_000_000;
const AT_ONCE = 6;

/** @param files paths of files that may lack their compressed copy */
export async function compress(files) {
  const waiting = files.filter((file) => SHRINKS.has(path.extname(file)));
  const work = async () => {
    for (let file = waiting.pop(); file; file = waiting.pop()) {
      const data = await fs.readFile(file);
      if (data.length < TOO_SMALL) continue;
      const small = await brotli(data, {
        params: {
          // The last step takes three times as long and saves a hundredth more.
          [BROTLI_PARAM_QUALITY]: data.length > LARGE ? 10 : 11,
          [BROTLI_PARAM_LGWIN]: 24,
          [BROTLI_PARAM_SIZE_HINT]: data.length,
        },
      });
      if (small.length < data.length) await fs.writeFile(`${file}.br`, small);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
}
