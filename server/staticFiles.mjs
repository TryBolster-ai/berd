import fs from "node:fs";
import path from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
};

// Smallest first. The release makes these copies (scripts/compress-dist.mjs).
const ENCODINGS = [
  { name: "br", suffix: ".br" },
  { name: "gzip", suffix: ".gz" },
];

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function accepts(header, encoding) {
  return String(header ?? "")
    .toLowerCase()
    .split(",")
    .some((part) => {
      const [name, ...params] = part.split(";").map((s) => s.trim());
      return name === encoding && !params.some((p) => /^q=0(\.0*)?$/.test(p));
    });
}

function resolveFile(staticDir, pathname) {
  let wanted;
  try {
    wanted = path.resolve(staticDir, `.${decodeURIComponent(pathname)}`);
  } catch {
    return null; // Not a real address.
  }
  if (wanted.startsWith(staticDir + path.sep) && isFile(wanted)) return wanted;
  // Every other address is a page of HQ. Not a missing file of a build, though: a tab
  // opened before a release asks for files that are gone, and used to get this page as
  // if it were the code it asked for.
  return pathname.startsWith("/assets/")
    ? null
    : path.join(staticDir, "index.html");
}

/**
 * Sends HQ's own files to a browser. Returns false when there is no build of HQ here.
 *
 * Sends the compressed copy of a file when the browser takes one: uncompressed, HQ took
 * over a minute to open on a slow connection. It never compresses while someone waits,
 * so a build without copies, such as a local one, is sent as it is.
 */
export function serveStaticFile(req, res, pathname, staticDir) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (!isFile(path.join(staticDir, "index.html"))) return false;
  const file = resolveFile(staticDir, pathname);
  if (!file) {
    res.writeHead(404, { "Cache-Control": "no-store" });
    res.end();
    return true;
  }

  const encoding = ENCODINGS.find(
    ({ name, suffix }) =>
      accepts(req.headers["accept-encoding"], name) && isFile(file + suffix),
  );
  const body = fs.readFileSync(file + (encoding?.suffix ?? ""));
  res.writeHead(200, {
    "Content-Type":
      MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": body.length,
    ...(encoding ? { "Content-Encoding": encoding.name } : {}),
    // Or a cache in between could hand the compressed copy to someone who can't read it.
    Vary: "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
    // A file in assets has a new name whenever it changes.
    "Cache-Control": file.startsWith(path.join(staticDir, "assets") + path.sep)
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  });
  res.end(req.method === "HEAD" ? undefined : body);
  return true;
}
