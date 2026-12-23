import { promisify } from "node:util";
import zlib from "node:zlib";

/* Makes what HQ sends smaller, in a way that the browser said it can unpack. */

const { BROTLI_PARAM_QUALITY, BROTLI_PARAM_SIZE_HINT } = zlib.constants;
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
/* Best first. Quality 6 takes a fifth of a second for the largest file, the PDF
   engine of 8 MB. The highest takes many seconds and saves only another tenth. */
export const ENCODINGS = {
  br: (data) =>
    brotli(data, {
      params: {
        [BROTLI_PARAM_QUALITY]: 6,
        [BROTLI_PARAM_SIZE_HINT]: data.length,
      },
    }),
  gzip,
};

/** The ways to pack that a browser can unpack. */
const takes = (header) =>
  new Set(
    String(header ?? "")
      .toLowerCase()
      .split(",")
      .flatMap((part) => {
        const [name, ...params] = part.split(";").map((s) => s.trim());
        const q = params.find((p) => p.startsWith("q="));
        return !q || Number(q.slice(2)) > 0 ? [name] : [];
      }),
  );

/** What the browser takes, or null to send the file as it is. */
export const encodingFor = (header) => {
  const wanted = takes(header);
  return Object.keys(ENCODINGS).find((name) => wanted.has(name)) ?? null;
};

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
  if (data.length < WORTH_IT || !takes(accepts).has("gzip"))
    return { data, headers: { Vary: "Accept-Encoding" } };
  return {
    data: await gzip(data),
    headers: { "Content-Encoding": "gzip", Vary: "Accept-Encoding" },
  };
}
