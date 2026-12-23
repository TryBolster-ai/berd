import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import { createWeb, isPublicAddress } from "../files/webCard.mjs";
import { describe } from "../files/webWords.mjs";
import { startServer } from "./helpers.mjs";
import { worked } from "./timing.mjs";

let hq;
let site;
let at;
/** A website for these tests. It is on this computer, which only `mine` may reach. */
const answers = {
  "/": (res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(
      `<html><head><title>Old title</title>
       <meta property="og:title" content="Caf&eacute; &amp; more">
       <meta content='What it &quot;is&quot;' name='description'>
       <meta property="og:image" content="/cover.png"></head>`,
    );
  },
  "/packed": (res) => {
    res.setHeader("Content-Type", "text/html");
    res.setHeader("Content-Encoding", "gzip");
    res.end(gzipSync("<title>Packed</title>"));
  },
  "/bomb": (res) => {
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Encoding", "gzip");
    res.end(gzipSync(Buffer.alloc(40_000_000)));
  },
  "/moved": (res) => res.writeHead(302, { Location: "/" }).end(),
  "/inside": (res) =>
    res.writeHead(302, { Location: "http://169.254.169.254/latest" }).end(),
  "/loop": (res) => res.writeHead(302, { Location: "/loop" }).end(),
  "/slow": () => {},
  "/cover.png": (res) => {
    res.setHeader("Content-Type", "image/png");
    res.end("picture");
  },
  "/drawing.svg": (res) => {
    res.setHeader("Content-Type", "image/svg+xml");
    res.end("<svg/>");
  },
};
const HERE = {
  mayReach: (address) => address === "127.0.0.1" || address === "::1",
  ports: null,
};
const mine = createWeb(HERE);

before(async () => {
  hq = await startServer();
  site = http.createServer((req, res) =>
    answers[req.url] ? answers[req.url](res) : res.writeHead(404).end(),
  );
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  at = `http://127.0.0.1:${site.address().port}`;
});
after(async () => {
  site.closeAllConnections();
  site.close();
  await hq.close();
});

test("only addresses on the open internet are public", () => {
  for (const address of ["93.184.216.34", "2606:2800:220:1::1"])
    assert.ok(isPublicAddress(address), address);
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "255.255.255.255",
    "::1",
    "::",
    "::ffff:10.0.0.1",
    "fe80::1",
    "fd00::1",
    "64:ff9b::a00:1",
    "2002:a00:1::",
    "not an address",
  ])
    assert.ok(!isPublicAddress(address), address);
});

test("the server never reads what is inside the company's network", async () => {
  const ask = (url, extra = "") =>
    hq.call("GET", `/files/web?url=${encodeURIComponent(url)}${extra}`, {
      as: "ana",
    });
  for (const url of [
    at,
    "http://localhost/",
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://169.254.169.254/latest/meta-data",
    "http://ana:secret@example.com/",
    "https://example.com:8443/",
    "file:///etc/passwd",
    "ftp://example.com/",
    "nonsense",
  ]) {
    assert.equal((await ask(url)).status, 400, url);
    assert.equal((await ask(url, "&as=picture")).status, 400, url);
  }
});

test("only people who are signed in can ask", async () => {
  const res = await hq.call("GET", "/files/web?url=https://example.com");
  assert.equal(res.status, 401);
});

test("a name that leads inside is refused when it is looked up", async () => {
  const strict = createWeb({ ports: null });
  const { port } = site.address();
  await assert.rejects(strict.card(`http://localhost:${port}/`), {
    statusCode: 400,
  });
});

test("a site cannot send the server on to somewhere inside", async () => {
  await assert.rejects(mine.card(`${at}/inside`), { statusCode: 400 });
  assert.equal((await mine.card(`${at}/moved`)).title, "Café & more");
  assert.equal(await mine.card(`${at}/loop`), null);
});

test("a card has the title, the description and the picture", async () => {
  assert.deepEqual(await mine.card(at), {
    title: "Café & more",
    description: 'What it "is"',
    image: `${at}/cover.png`,
  });
  assert.equal((await mine.card(`${at}/packed`)).title, "Packed");
});

test("a site that is slow, gone or not a page has no card", async () => {
  // Only here, as a busy computer needs longer than this for the others.
  const hasty = createWeb({ ...HERE, timeMs: 200 });
  assert.equal(await hasty.card(`${at}/slow`), null);
  assert.equal(await mine.card(`${at}/gone`), null);
  assert.equal(await mine.card(`${at}/cover.png`), null);
});

test("pictures are read, but not drawings and nothing too large", async () => {
  const { file, data } = await mine.picture(`${at}/cover.png`);
  assert.deepEqual(file, { name: "cover.png", mime: "image/png" });
  assert.equal(data.toString(), "picture");
  for (const none of [`${at}/drawing.svg`, at, `${at}/gone`])
    assert.equal(await mine.picture(none), null, none);
  await assert.rejects(mine.picture(`${at}/bomb`), /too large/);
});

test("a page made to be hard to read takes no time", () => {
  const start = worked();
  describe("<meta ".repeat(200_000), "https://example.com");
  describe(`<title ${"<title ".repeat(100_000)}`, "https://example.com");
  // Seconds for a slow computer, and minutes before this was looked after.
  assert.ok(worked() - start < 2_000);
});
