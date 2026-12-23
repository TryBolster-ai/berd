import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import zlib from "node:zlib";
import { createOffice, officeSettings } from "../office.mjs";
import { startServer } from "./helpers.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-office-"));
const program = "let a = 1;\n".repeat(500);
let hq;
let office;
before(async () => {
  fs.mkdirSync(path.join(dir, "v1"));
  fs.writeFileSync(path.join(dir, "host.html"), "<p>Editor</p>");
  fs.writeFileSync(path.join(dir, "v1/app.js"), program);
  fs.writeFileSync(
    path.join(dir, "v1/app.js.br"),
    zlib.brotliCompressSync(program),
  );
  office = createOffice({ dir, port: 0, origin: null });
  await office.listen("127.0.0.1");
  hq = await startServer({ office });
});
after(async () => {
  await office.close();
  await hq.close();
  fs.rmSync(dir, { recursive: true });
});
const address = async () =>
  (await hq.call("GET", "/files/office", { as: "ana" })).body.address;

test("the editors are on an address of their own, on the same host", async () => {
  assert.match(await address(), /^http:\/\/127\.0\.0\.1:\d+$/);
  const { status } = await hq.call("GET", "/files/office", {});
  assert.equal(status, 401);
});

test("they may not talk to anything, HQ included", async () => {
  for (const file of ["/host.html", "/v1/app.js", "/missing.js"]) {
    const res = await fetch((await address()) + file);
    const policy = res.headers.get("content-security-policy");
    assert.match(policy, /connect-src 'self' data: blob:(;|$)/, file);
    await res.arrayBuffer();
  }
});

test("only the handlers that the editors come with can run from a tag", async () => {
  const res = await fetch(`${await address()}/host.html`);
  const policy = res.headers.get("content-security-policy").split("; ");
  const handlers = policy.find((one) => one.startsWith("script-src-attr "));
  assert.match(handlers, /^script-src-attr 'unsafe-hashes'( 'sha256-[^']+')+$/);
  // As a browser works them out.
  assert.ok(handlers.includes("MhtPZXr7+LpJUY5qtMutB+qWfQtMaPccfe7QXtCcEYc="));
  assert.ok(!handlers.includes("unsafe-inline"));
  await res.arrayBuffer();
});

test("only the first page is asked for each time", async () => {
  const at = await address();
  const page = await fetch(`${at}/host.html`);
  assert.equal(page.headers.get("cache-control"), "no-cache");
  assert.equal(await page.text(), "<p>Editor</p>");
  const app = await fetch(`${at}/v1/app.js`, {
    headers: { "Accept-Encoding": "br" },
  });
  assert.match(app.headers.get("cache-control"), /immutable/);
  assert.equal(app.headers.get("content-encoding"), "br");
  assert.equal(await app.text(), program);
});

test("nothing outside its folder can be read, and nothing can be sent", async () => {
  const at = await address();
  for (const file of ["/", "/v1", "/..%2f..%2fetc%2fpasswd", "/%"])
    assert.equal((await fetch(at + file)).status, 404, file);
  assert.equal(
    (await fetch(`${at}/host.html`, { method: "POST" })).status,
    404,
  );
});

test("HQ works without them", async () => {
  const none = createOffice({ dir: `${dir}/none`, port: 0, origin: null });
  await none.listen("127.0.0.1");
  assert.equal(none.addressFor({ headers: { host: "hq.test" } }), null);
  await none.close();
  // Another program has the port.
  const taken = net.createServer().listen(0, "127.0.0.1");
  await new Promise((r) => taken.once("listening", r));
  const late = createOffice({ dir, port: taken.address().port, origin: null });
  assert.equal(await late.listen("127.0.0.1"), false);
  assert.equal(late.addressFor({ headers: { host: "hq.test" } }), null);
  taken.close();
});

test("behind a load balancer they are only where a setting says", async () => {
  const office = createOffice({ dir, port: 0, origin: null });
  await office.listen("127.0.0.1");
  const from = (headers) =>
    office.addressFor({ headers: { host: "hq.test:4152", ...headers } });
  assert.match(from({}), /^http:\/\/hq\.test:\d+$/);
  assert.equal(from({ "x-forwarded-proto": "https" }), null);
  assert.equal(from({ "x-forwarded-for": "10.0.0.1" }), null);
  assert.equal(from({ host: "no name" }), null);
  await office.close();
});

test("a deployment can name the address", async () => {
  const settings = officeSettings(
    { BOLSTER_HQ_OFFICE_ORIGIN: "https://office.test/" },
    4152,
  );
  assert.equal(settings.port, 4153);
  const named = createOffice({ ...settings, dir, port: 0 });
  await named.listen("127.0.0.1");
  assert.equal(
    named.addressFor({
      headers: { host: "hq.test", "x-forwarded-proto": "https" },
    }),
    "https://office.test",
  );
  await named.close();
});

test("a load balancer can send that address to HQ's own port", async () => {
  const named = createOffice({ dir, port: 0, origin: "https://office.test" });
  const both = await startServer({ office: named });
  // fetch does not let anyone choose the name that is asked for.
  const ask = (host, file, method = "GET") =>
    new Promise((resolve, reject) => {
      const { port } = both.server.address();
      http
        .request({ port, path: file, method, headers: { host } })
        .on("error", reject)
        .on("response", async (res) =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: (await res.toArray()).join(""),
          }),
        )
        .end();
    });

  const page = await ask("office.test", "/host.html");
  assert.equal(page.text, "<p>Editor</p>");
  assert.match(page.headers["content-security-policy"], /connect-src 'self'/);
  assert.equal((await ask("Office.Test", "/v1/app.js")).text, program);

  // The browser lets the editors read all that is under their name. So nothing of HQ is.
  for (const file of [
    "/api/v1/health",
    "/api/v1/files",
    "/",
    "/index.html",
    "//",
  ]) {
    const res = await ask("office.test", file);
    assert.equal(res.status, 404, file);
    assert.equal(res.headers["access-control-allow-origin"], undefined, file);
  }
  assert.equal(
    (await ask("office.test", "/api/v1/auth/login", "POST")).status,
    404,
  );
  assert.equal(
    (await ask("office.test", "/api/v1/files", "OPTIONS")).status,
    404,
  );

  // And HQ is as it was under any other name, without the editors.
  for (const host of ["hq.test", "10.0.0.1:4152", "office.test.evil.test"]) {
    assert.equal((await ask(host, "/api/v1/health")).status, 200, host);
    assert.notEqual(
      (await ask(host, "/host.html")).text,
      "<p>Editor</p>",
      host,
    );
  }
  await both.close();
});
