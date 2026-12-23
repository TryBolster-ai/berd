import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream";
import { promisify } from "node:util";
import zlib from "node:zlib";

/* Files that are the same for everyone: HQ's own page and everything it loads, from
   the folder `pnpm build` makes, and the office editors.

   Only these files are compressed. Live updates and what people store in HQ go out
   as they are: an event would wait in the compressor, and most stored files are
   compressed already. */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  // Browsers only compile it while it arrives when it has this type.
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
};
/** Such a file beside the real one was compressed when it was built. */
const BUILT = { br: ".br" };
/** The rest is made small already. */
const SHRINKS = new Set(
  ".html .js .mjs .css .json .svg .wasm .ttf .txt".split(" "),
);
const TOO_SMALL = 1_024;

const { BROTLI_PARAM_QUALITY, BROTLI_PARAM_SIZE_HINT } = zlib.constants;
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
/* Best first. Quality 6 takes a fifth of a second for the largest file, the PDF
   engine of 8 MB. The highest takes many seconds and saves only another tenth. */
const ENCODINGS = {
  br: (data) =>
    brotli(data, {
      params: {
        [BROTLI_PARAM_QUALITY]: 6,
        [BROTLI_PARAM_SIZE_HINT]: data.length,
      },
    }),
  gzip,
};

/** What the browser takes, or null to send the file as it is. */
function encodingFor(header) {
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
  return Object.keys(ENCODINGS).find((name) => wanted.get(name) > 0) ?? null;
}

/** Each file is compressed once, the first time someone asks, and then kept. */
const shrunk = new Map();
function compressed(filePath, encoding, etag) {
  const key = `${encoding}:${filePath}`;
  const had = shrunk.get(key);
  if (had?.etag === etag) return had.data;
  const data = fs.promises.readFile(filePath).then(ENCODINGS[encoding]);
  shrunk.set(key, { etag, data });
  data.catch(() => shrunk.delete(key));
  return data;
}

/* The build puts a hash of the content in these names, so such a file never
   changes. */
const HASHED = /[\\/]assets[\\/].*-[\w-]{8}\.\w+$/;
/* Bolster's fonts and pictures have no hash. A new one may take a day to show. */
const LOOKS = /\.(woff2?|ttf|png|jpe?g|webp|svg|ico)$/i;
const cachingOf = (filePath) => {
  if (HASHED.test(filePath)) return "public, max-age=31536000, immutable";
  if (LOOKS.test(filePath)) return "public, max-age=86400";
  // Asked about each time, so a new version of HQ shows at once.
  return "no-cache";
};

function find(pathname, staticDir, isApp) {
  let wanted;
  try {
    wanted = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = path.posix.normalize(wanted).replace(/^\/+/, "");
  const candidate = path.resolve(staticDir, relative || "index.html");
  const inside =
    candidate === staticDir || candidate.startsWith(`${staticDir}${path.sep}`);
  if (!inside) return null;
  const stat = fs.statSync(candidate, { throwIfNoEntry: false });
  if (stat?.isFile()) return { filePath: candidate, stat };
  if (!isApp) return null;
  // Any other address is a place in HQ, which the page itself finds.
  const index = path.join(staticDir, "index.html");
  return { filePath: index, stat: fs.statSync(index) };
}

/** Answers with a file of HQ's page. False when this is not a request for one. */
export function serveStatic(req, res, pathname, staticDir) {
  if (pathname.startsWith("/api/")) return false;
  if (!staticDir || !fs.existsSync(path.join(staticDir, "index.html")))
    return false;
  return serveFile(req, res, pathname, staticDir, { isApp: true });
}

/**
 * Answers with a file from a folder. False when there is none.
 *
 * @param isApp an address without a file gets index.html
 * @param headers for every answer
 * @param caching the `Cache-Control` for a file
 */
export function serveFile(
  req,
  res,
  pathname,
  dir,
  { isApp = false, headers = {}, caching = cachingOf } = {},
) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const found = find(pathname, dir, isApp);
  if (!found) return false;
  void send(req, res, { ...found, more: headers, caching }).catch((err) => {
    console.error("[static]", err.message);
    if (res.headersSent) return res.destroy();
    res.writeHead(500).end();
  });
  return true;
}

async function send(req, res, { filePath, stat, more, caching }) {
  const ext = path.extname(filePath).toLowerCase();
  const etag = `W/"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
  const shrinks = SHRINKS.has(ext) && stat.size >= TOO_SMALL;
  const encoding = shrinks ? encodingFor(req.headers["accept-encoding"]) : null;
  const headers = {
    ...more,
    "Content-Type": MIME[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": caching(filePath),
    ETag: etag,
    ...(shrinks && { Vary: "Accept-Encoding" }),
  };
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers).end();
    return;
  }
  const stream = (from, size, extra) => {
    res.writeHead(200, { ...headers, ...extra, "Content-Length": size });
    if (req.method === "HEAD") return void res.end();
    pipeline(fs.createReadStream(from), res, (err) => {
      // They closed the page.
      if (err && err.code !== "ERR_STREAM_PREMATURE_CLOSE")
        console.error("[static]", err.message);
    });
  };
  if (!encoding) return stream(filePath, stat.size);
  const built = filePath + BUILT[encoding];
  const { size } = fs.statSync(built, { throwIfNoEntry: false }) ?? {};
  if (size) return stream(built, size, { "Content-Encoding": encoding });
  const data = await compressed(filePath, encoding, etag);
  res.writeHead(200, {
    ...headers,
    "Content-Encoding": encoding,
    "Content-Length": data.length,
  });
  res.end(req.method === "HEAD" ? undefined : data);
}
