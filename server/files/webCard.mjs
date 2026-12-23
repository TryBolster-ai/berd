import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import { FileError } from "./errors.mjs";
import { describe, textOf } from "./webWords.mjs";

/* Reads other websites for pages: what a link is about, to show it as a card, and
   the pictures in what someone pasted. The server asks, because a browser may not
   read other sites, and so that a site never learns who in the company reads it.

   Anyone signed in can name any address, so nothing inside the company's own network
   may ever be reached this way. That is checked where the connection is made and not
   on the name: a name can lead anywhere, and somewhere else a moment later. */

const TIME_MS = 8_000;
const MOST_HOPS = 4;
/** What describes a page is near its start, but some sites put scripts before it. */
const MOST_HTML = 1_500_000;
const MOST_PICTURE = 15_000_000;
const PICTURES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
};

const inside = new net.BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
])
  inside.addSubnet(address, bits, "ipv4");
// Inside the public range, but they lead to an IPv4 address or nowhere.
for (const [address, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
])
  inside.addSubnet(address, bits, "ipv6");
const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

/** Whether an IP address is one on the open internet. Everything unknown is not. */
export function isPublicAddress(address) {
  const kind = net.isIP(address);
  if (kind === 4) return !inside.check(address, "ipv4");
  return (
    kind === 6 &&
    publicV6.check(address, "ipv6") &&
    !inside.check(address, "ipv6")
  );
}

const refused = () => new FileError("HQ only reads public websites");
const unreachable = () => new FileError("That website could not be read", 404);

/**
 * @param mayReach whether an IP address may be connected to. Only tests change it.
 * @param ports the ports a site may be on. Empty means the usual one.
 */
export function createWeb({
  mayReach = isPublicAddress,
  ports = [""],
  timeMs = TIME_MS,
} = {}) {
  const check = (address) => {
    let url;
    try {
      url = new URL(address);
    } catch {
      throw refused();
    }
    if (!["http:", "https:"].includes(url.protocol)) throw refused();
    if (url.username || url.password) throw refused();
    if (ports && !ports.includes(url.port)) throw refused();
    // An address written as numbers is never looked up, so it is checked here.
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && !mayReach(host)) throw refused();
    return url;
  };

  /** Finds where a name leads and refuses what is inside. The connection is made to
      what was checked, so the name cannot mean something else by then. */
  const lookup = (host, options, done) =>
    dns.lookup(host, { ...options, all: true }, (err, found) => {
      if (err) return done(err);
      if (found.length === 0 || !found.every((a) => mayReach(a.address)))
        return done(refused());
      if (options.all) return done(null, found);
      done(null, found[0].address, found[0].family);
    });

  const ask = (url, accept, signal) =>
    new Promise((resolve, reject) => {
      const req = (url.protocol === "https:" ? https : http).get(
        url,
        {
          lookup,
          signal,
          headers: {
            Accept: accept,
            "Accept-Encoding": "gzip, br",
            "Accept-Language": "en",
            "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)",
          },
        },
        resolve,
      );
      req.on("error", reject);
    });

  const UNPACK = {
    gzip: zlib.createGunzip,
    br: zlib.createBrotliDecompress,
  };

  /** Stops at `most`, counted after unpacking: a small answer can hold a huge one. */
  const read = async (res, most, { cut }) => {
    const unpack = UNPACK[res.headers["content-encoding"]]?.();
    const body = unpack ? res.pipe(unpack) : res;
    if (unpack) res.on("error", (err) => unpack.destroy(err));
    const parts = [];
    let size = 0;
    try {
      for await (const part of body) {
        parts.push(part);
        size += part.length;
        if (size <= most) continue;
        if (!cut) throw new FileError("That picture is too large");
        break;
      }
    } finally {
      res.destroy();
    }
    return Buffer.concat(parts).subarray(0, most);
  };

  /** Follows a site to where it sends people, checking every step. */
  const open = async (address, accept, signal) => {
    let url = check(address);
    for (let hop = 0; hop <= MOST_HOPS; hop += 1) {
      const res = await ask(url, accept, signal);
      const next = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && next) {
        res.destroy();
        url = check(new URL(next, url).href);
        continue;
      }
      if (res.statusCode !== 200) {
        res.destroy();
        throw unreachable();
      }
      const [type] = (res.headers["content-type"] ?? "").split(";");
      return { url, res, type: type.trim().toLowerCase() };
    }
    throw unreachable();
  };

  const within = async (work) => {
    try {
      return await work(AbortSignal.timeout(timeMs));
    } catch (err) {
      // The rest is how a connection failed, which says too much about the network.
      throw err instanceof FileError ? err : unreachable();
    }
  };

  return {
    /** What a link is about: `{ title, description, image }`. Null when its site says
        nothing or cannot be reached, which for a card is no reason to fail. */
    async card(address) {
      check(address);
      return orNothing(
        within(async (signal) => {
          const { url, res, type } = await open(address, "text/html", signal);
          if (!/^(text\/html|application\/xhtml\+xml)$/.test(type)) {
            res.destroy();
            return null;
          }
          const bytes = await read(res, MOST_HTML, { cut: true });
          return describe(textOf(bytes, res.headers["content-type"]), url);
        }),
      );
    },

    /** A picture on another site, to keep it in the page. No drawings (SVG), as those
        can hold scripts. Null when there is none. */
    async picture(address) {
      check(address);
      return orNothing(
        within(async (signal) => {
          const { url, res, type } = await open(address, "image/*", signal);
          if (!(type in PICTURES)) {
            res.destroy();
            return null;
          }
          const data = await read(res, MOST_PICTURE, { cut: false });
          const last = decode(url.pathname.split("/").pop() ?? "");
          const name =
            last.replace(/\.\w{1,5}$/, "").slice(0, 100) || "Picture";
          return {
            status: 200,
            file: { name: `${name}.${PICTURES[type]}`, mime: type },
            data,
          };
        }),
      );
    },
  };
}

/** A website that is slow or gone is nothing that went wrong in HQ. */
async function orNothing(work) {
  try {
    return await work;
  } catch (err) {
    if (err.statusCode === 404) return null;
    throw err;
  }
}

const decode = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export const web = createWeb();
