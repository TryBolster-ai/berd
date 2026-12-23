import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveFile } from "./staticFiles.mjs";

/* The editors for documents, spreadsheets and slides, on an address of their own.

   They are a large program by others that opens files from anywhere. On another
   address the browser keeps it away from HQ: it cannot read how someone is signed in,
   and cannot ask HQ for anything. HQ's page hands it the one file that is open and
   takes the changes from it. So this only gives out the program, which is the same
   for everyone, and nobody has to sign in for it.

   It is another port on the same host, unless BOLSTER_HQ_OFFICE_ORIGIN names an
   address. Without the editors in BOLSTER_HQ_OFFICE_DIR, HQ works as before and
   offers such files as a download. See office/README.md for where they come from. */

const HOST_PAGE = "host.html";

/* The little code that the program has inside its own tags. Any other there comes from a
   file, or from the name of a person or a sheet, in a place that forgot to treat it as
   text. That is how such names usually get to run something, so none of it does. */
const OWN_HANDLERS = [
  "this.media='all'",
  "event.stopPropagation();",
  "_private_on_ih_click(event)",
];
const hashOf = (code) =>
  `'sha256-${crypto.createHash("sha256").update(code).digest("base64")}'`;

/* The program makes code from text in places, which is why it may. Nothing may leave
   it: a file made to do harm has nowhere to send what it finds. */
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
  `script-src-attr 'unsafe-hashes' ${OWN_HANDLERS.map(hashOf).join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "form-action 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

/* The build puts everything but the first page in a folder named after its version. */
const caching = (filePath) =>
  path.basename(filePath) === HOST_PAGE
    ? "no-cache"
    : "public, max-age=31536000, immutable";

export const officeSettings = (env, hqPort) => ({
  dir: env.BOLSTER_HQ_OFFICE_DIR
    ? path.resolve(env.BOLSTER_HQ_OFFICE_DIR)
    : fileURLToPath(new URL("../office/dist", import.meta.url)),
  port: Number(env.BOLSTER_HQ_OFFICE_PORT || hqPort + 1),
  origin: env.BOLSTER_HQ_OFFICE_ORIGIN?.replace(/\/+$/, "") || null,
});

export function createOffice({ dir, port, origin }) {
  let isListening = false;
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url || "/", "http://office");
    const headers = {
      "Content-Security-Policy": POLICY,
      "Referrer-Policy": "no-referrer",
    };
    if (!serveFile(req, res, pathname, dir, { headers, caching }))
      res.writeHead(404, headers).end();
  });
  server.on("error", (err) => {
    // HQ itself goes on.
    console.error(`[office] cannot use port ${port}: ${err.message}`);
  });

  return {
    listen(host) {
      return new Promise((resolve) => {
        server.once("error", () => resolve(false));
        server.listen(port, host, () => {
          isListening = true;
          resolve(true);
        });
      });
    },
    close: () => new Promise((resolve) => server.close(resolve)),

    /** Where the editors are for someone who reached HQ this way, or null when there
        are none. */
    addressFor(req) {
      if (!isListening || !fs.existsSync(path.join(dir, HOST_PAGE)))
        return null;
      if (origin) return origin;
      const forwarded = req.headers["x-forwarded-proto"];
      const protocol = String(forwarded ?? "http")
        .split(",")[0]
        .trim();
      const url = new URL(`${protocol}://${req.headers.host}`);
      url.port = String(server.address().port);
      return url.origin;
    },
  };
}
