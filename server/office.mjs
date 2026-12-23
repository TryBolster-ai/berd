import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { keepIdle } from "./idleConnections.mjs";
import { serveFile } from "./staticFiles.mjs";

/* The editors for documents, spreadsheets and slides, on an address of their own.

   They are a large program by others that opens files from anywhere. On another
   address the browser keeps it away from HQ: it cannot read how someone is signed in,
   and cannot ask HQ for anything. HQ's page hands it the one file that is open and
   takes the changes from it. So this only gives out the program, which is the same
   for everyone, and nobody has to sign in for it.

   It is another port on the same host, unless BOLSTER_HQ_OFFICE_ORIGIN names an
   address. Then HQ's own port gives them out as well, to whoever asks for that name, and
   nothing else under it. So a load balancer only has to send one more name to where HQ
   already is, with no second port to open. Behind a load balancer or another proxy only
   that setting counts: the other port is closed there as a rule, and a browser that asks
   for it hears nothing at all.

   Without an address, or without the editors in BOLSTER_HQ_OFFICE_DIR, HQ works as
   before and offers such files as a download. See office/README.md for where they come
   from. */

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

/** What a proxy adds to a request. */
const PROXY_SAYS = ["x-forwarded-proto", "x-forwarded-for", "forwarded"];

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
  const give = (req, res) => {
    const headers = {
      "Content-Security-Policy": POLICY,
      "Referrer-Policy": "no-referrer",
    };
    // Null for what is no address, such as "//".
    const url = URL.parse(req.url || "/", "http://office");
    if (!url || !serveFile(req, res, url.pathname, dir, { headers, caching }))
      res.writeHead(404, headers).end();
  };
  const server = http.createServer(give);
  server.on("error", (err) => {
    // HQ itself goes on.
    console.error(`[office] cannot use port ${port}: ${err.message}`);
  });
  keepIdle(server);

  const ownName = origin && new URL(origin).host;

  return {
    /** Answers a request to HQ's port that is for the editors' own name, and says
        whether it was one. Under that name nothing of HQ may be found: the browser would
        let the editors read it. */
    answer(req, res) {
      if (!ownName || req.headers.host?.toLowerCase() !== ownName) return false;
      give(req, res);
      return true;
    },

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
        are none, or none that they could reach. It used to name the port in front of a
        load balancer too, where whoever opened a document waited for minutes. */
    addressFor(req) {
      if (!fs.existsSync(path.join(dir, HOST_PAGE))) return null;
      if (origin) return origin;
      if (!isListening) return null;
      if (PROXY_SAYS.some((name) => name in req.headers)) return null;
      // A name that is no name has no other port either.
      const url = URL.parse(`http://${req.headers.host}`);
      if (!url) return null;
      url.port = String(server.address().port);
      return url.origin;
    },
  };
}
