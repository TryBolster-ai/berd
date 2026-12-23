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
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  // Browsers only compile it while it arrives when it has this type.
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".webm": "video/webm",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
};
/** The rest is made small already. */
const SHRINKS = new Set(
  ".html .js .mjs .css .json .svg .wasm .ttf .txt".split(" "),
);
const TOO_SMALL = 1_024;

const { BROTLI_PARAM_QUALITY, BROTLI_PARAM_SIZE_HINT } = zlib.constants;
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
/* Best first. `suffix` is the copy beside the file that a release makes ahead of time,
   as small as it gets (scripts/compress-dist.mjs, office/build/compress.mjs).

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

/** What this browser can read, best first. */
function encodingsFor(header) {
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

/** Also null for a name no file can have, such as one with a zero in it. */
function statOf(file) {
  try {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    return stat?.isFile() ? stat : null;
  } catch {
    return null;
  }
}

/** Each file is compressed once, the first time someone asks, and then kept. */
const shrunk = new Map();
function compressed(filePath, { name, shrink }, etag) {
  const key = `${name}:${filePath}`;
  const had = shrunk.get(key);
  if (had?.etag === etag) return had.data;
  const data = fs.promises.readFile(filePath).then(shrink);
  shrunk.set(key, { etag, data });
  data.catch(() => shrunk.delete(key));
  return data;
}

/* A release makes a copy of everything that gets smaller, so there a file without one
   goes out as it is and nobody waits for a compressor. */
const hasCopies = (dir, { suffix }) =>
  fs.readdirSync(dir).some((name) => name.endsWith(suffix));

/** How to send a file: the copy a release made, one made now, or null for as it is. */
function packed(filePath, header) {
  const encodings = encodingsFor(header);
  for (const encoding of encodings) {
    const copy = statOf(filePath + encoding.suffix);
    if (copy) return { encoding, copy };
  }
  const [encoding] = encodings;
  return encoding && !hasCopies(path.dirname(filePath), encoding)
    ? { encoding }
    : null;
}

/* What the build makes itself is right in this folder, with a hash of its content in its
   name: a new version has a new name. Bolster's fonts and pictures are in folders of
   their own and have no hash, so a new one may take a day to show. */
const BUILT = "assets";
const LOOKS = /\.(woff2?|ttf|png|jpe?g|webp|webm|svg|ico)$/i;
const cachingOf = (filePath, dir) => {
  if (path.dirname(filePath) === path.join(dir, BUILT))
    return "public, max-age=31536000, immutable";
  if (LOOKS.test(filePath)) return "public, max-age=86400";
  // Asked about each time, so a new version of HQ shows at once.
  return "no-cache";
};

/** The file at an address, or null. */
function find(pathname, dir) {
  let wanted;
  try {
    wanted = path.resolve(dir, `.${decodeURIComponent(pathname)}`);
  } catch {
    return null; // Not a real address.
  }
  if (!wanted.startsWith(dir + path.sep)) return null;
  const stat = statOf(wanted);
  return stat && { filePath: wanted, stat };
}

/* Every other address is a page of HQ, which the page itself finds. Not a missing file
   of a build, though: a tab opened before a release asks for files that are gone, and
   used to get this page as if it were the code it asked for. */
function isPage(pathname) {
  if (pathname.startsWith(`/${BUILT}/`)) return false;
  try {
    decodeURIComponent(pathname);
    return true;
  } catch {
    return false;
  }
}

/** Answers with HQ's own page or a file of it. False when there is no build of HQ here,
    or when this is not a request for one. */
export function serveStatic(req, res, pathname, staticDir) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (pathname.startsWith("/api/") || !staticDir) return false;
  if (!statOf(path.join(staticDir, "index.html"))) return false;
  if (serveFile(req, res, pathname, staticDir)) return true;
  if (isPage(pathname)) return serveFile(req, res, "/index.html", staticDir);
  // Not remembered: it may be there after the next release.
  res.writeHead(404, { "Cache-Control": "no-store" }).end();
  return true;
}

/**
 * Answers with a file from a folder. False when there is none.
 *
 * @param headers for every answer
 * @param caching the `Cache-Control` for a file
 */
export function serveFile(
  req,
  res,
  pathname,
  dir,
  { headers = {}, caching = cachingOf } = {},
) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const found = find(pathname, dir);
  if (!found) return false;
  void send(req, res, {
    ...found,
    headers: { ...headers, "Cache-Control": caching(found.filePath, dir) },
  }).catch((err) => {
    console.error("[static]", err.message);
    if (res.headersSent) return res.destroy();
    res.writeHead(500).end();
  });
  return true;
}

async function send(req, res, { filePath, stat, headers: more }) {
  const ext = path.extname(filePath).toLowerCase();
  const etag = `W/"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
  const shrinks = SHRINKS.has(ext) && stat.size >= TOO_SMALL;
  const headers = {
    ...more,
    "Content-Type": MIME[ext] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    ETag: etag,
    // Or a cache in between could hand the compressed copy to someone who can't read it.
    ...(shrinks && { Vary: "Accept-Encoding" }),
  };
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers).end();
    return;
  }
  const as = shrinks ? packed(filePath, req.headers["accept-encoding"]) : null;
  if (as) headers["Content-Encoding"] = as.encoding.name;
  if (as && !as.copy) {
    const data = await compressed(filePath, as.encoding, etag);
    res.writeHead(200, { ...headers, "Content-Length": data.length });
    res.end(req.method === "HEAD" ? undefined : data);
    return;
  }
  const from = as ? filePath + as.encoding.suffix : filePath;
  res.writeHead(200, {
    ...headers,
    "Content-Length": (as?.copy ?? stat).size,
  });
  if (req.method === "HEAD") return void res.end();
  pipeline(fs.createReadStream(from), res, (err) => {
    // They closed the page.
    if (err && err.code !== "ERR_STREAM_PREMATURE_CLOSE")
      console.error("[static]", err.message);
  });
}
