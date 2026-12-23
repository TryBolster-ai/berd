import { promisify } from "node:util";
import zlib from "node:zlib";

/* Makes what HQ sends smaller, in a way that the browser said it can unpack. */

const { BROTLI_PARAM_QUALITY, BROTLI_PARAM_SIZE_HINT } = zlib.constants;
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
/* Best first. `suffix` is the copy beside a file that a release makes ahead of time, as
   small as it gets (scripts/compress-dist.mjs, office/build/compress.mjs).

   `shrink` is for a build without copies, such as a local one. Quality 6 takes a fifth
   of a second for the largest file, the PDF engine of 8 MB. The highest takes many
   seconds and saves only another tenth. */
const ENCODINGS = [
  {
    name: "br",
    suffix: ".br",
    shrink: (data) =>
      brotli(data, {
        params: {
          [BROTLI_PARAM_QUALITY]: 6,
          [BROTLI_PARAM_SIZE_HINT]: data.length,
        },
      }),
  },
  { name: "gzip", suffix: ".gz", shrink: gzip },
];

/** What this browser can unpack, best first. */
export function encodingsFor(header) {
  const wanted = new Map(
    String(header ?? "")
      .toLowerCase()
      .split(",")
      .map((part) => {
        const [name, ...params] = part.split(";").map((s) => s.trim());
        const q = params.find((p) => p.startsWith("q="));
        return [name, q ? Number(q.slice(2)) : 1];
      }),
  );
  return ENCODINGS.filter(({ name }) => wanted.get(name) > 0);
}

/** Shorter answers arrive in one go whatever is done to them. */
const WORTH_IT = 8_000;

/**
 * An answer as bytes, packed when that is worth it. Everyone's browser asks for the list
 * of all files when HQ opens and whenever a folder moves. With seven thousand files that
 * is 4.6 MB, and a tenth of it packed. Always gzip: brotli takes five times as long, and
 * here people wait for it each time.
 *
 * @param accepts what the browser says it can unpack
 */
export async function packedJson(value, accepts) {
  const data = Buffer.from(JSON.stringify(value) ?? "");
  if (
    data.length < WORTH_IT ||
    !encodingsFor(accepts).some(({ name }) => name === "gzip")
  )
    return { data, headers: { Vary: "Accept-Encoding" } };
  return {
    data: await gzip(data),
    headers: { "Content-Encoding": "gzip", Vary: "Accept-Encoding" },
  };
}
