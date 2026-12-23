// Puts a compressed copy beside each file of the web build that gets smaller, for the HQ server to
// send (server/staticFiles.mjs). Done once at release, so it can take the time to make
// them as small as they get.
//
// Not part of `pnpm build`: the desktop and phone apps read their files from the
// device, and the copies would only make those apps bigger.
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

const dist = path.resolve(process.argv[2] ?? "dist");
// Pictures and woff2 fonts are compressed already. A tiny file gains nothing.
const COMPRESSIBLE = /\.(js|mjs|css|html|json|svg|txt|wasm|ttf)$/;
const MIN_BYTES = 1024;

const brotli = promisify(brotliCompress);
const zip = promisify(gzip);

const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && COMPRESSIBLE.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name));

const totals = { files: 0, before: 0, after: 0 };
await Promise.all(
  files.map(async (file) => {
    const body = await readFile(file);
    if (body.length < MIN_BYTES) return;
    const [br, gz] = await Promise.all([
      brotli(body, {
        params: { [constants.BROTLI_PARAM_SIZE_HINT]: body.length },
      }),
      zip(body, { level: 9 }),
    ]);
    await Promise.all([
      writeFile(`${file}.br`, br),
      writeFile(`${file}.gz`, gz),
    ]);
    totals.files += 1;
    totals.before += body.length;
    totals.after += br.length;
  }),
);
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
console.log(
  `Compressed ${totals.files} files: ${mb(totals.before)} to ${mb(totals.after)}`,
);
