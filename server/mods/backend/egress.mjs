import dns from "node:dns";
import https from "node:https";
import net from "node:net";
import { ModError } from "../errors.mjs";

const TIMEOUT_MS = 15_000;
const MAX_SENT = 1_000_000;
const MAX_RECEIVED = 5_000_000;
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];

/* Everything that is not the public internet. HQ runs inside a cloud account,
   where such addresses reach the database and the machine's own credentials. */
const inside = new net.BlockList();
for (const [range, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
])
  inside.addSubnet(range, bits, "ipv4");
/** The only IPv6 addresses given out on the public internet. */
const outside6 = new net.BlockList();
outside6.addSubnet("2000::", 3, "ipv6");
/** Ways to write an IPv4 address, or a tunnel to one, as IPv6. */
const disguised = new net.BlockList();
for (const [range, bits] of [
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
])
  disguised.addSubnet(range, bits, "ipv6");

export const isPublicAddress = (address) =>
  net.isIPv4(address)
    ? !inside.check(address, "ipv4")
    : outside6.check(address, "ipv6") && !disguised.check(address, "ipv6");

/* Checked on the address that is then connected to. Checking the name first and
   connecting later lets it point somewhere else in between. */
function publicLookup(host, options, callback) {
  dns.lookup(host, { ...options, all: true }, (err, found) => {
    if (err) return callback(err);
    if (!found.length || !found.every((a) => isPublicAddress(a.address)))
      return callback(new ModError(`${host} is not on the public internet`));
    if (options.all) callback(null, found);
    else callback(null, found[0].address, found[0].family);
  });
}

/**
 * One request to a host the mod declared. Redirects are answered as they are and
 * not followed: the next address may be one nobody agreed to, and would get the
 * same key.
 */
export async function sendRequest({ url, method, headers, body }) {
  // An address is connected to without a lookup, so publicLookup never sees it.
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, "")))
    throw new ModError("Name the host, not its address");
  if (body && Buffer.byteLength(body) > MAX_SENT)
    throw new ModError("That is too much to send at once");
  return new Promise((resolve, reject) => {
    const fail = (err) =>
      reject(
        err.statusCode
          ? err
          : new ModError(`${url.hostname} could not be reached`, 502),
      );
    const req = https.request(
      url,
      {
        method,
        headers,
        lookup: publicLookup,
        agent: false,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_RECEIVED)
            req.destroy(new ModError(`${url.hostname} sent too much`));
          else chunks.push(chunk);
        });
        res.on("error", fail);
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", fail);
    req.end(body);
  });
}

/** The address and method of a request, if the mod may make it. */
export function checkRequest({ url, method = "GET" }, hosts) {
  let target;
  try {
    target = new URL(String(url));
  } catch {
    throw new ModError(`"${url}" is not a web address`);
  }
  if (target.protocol !== "https:" || target.username || target.port)
    throw new ModError("Only plain https addresses can be called");
  if (!hosts.includes(target.hostname))
    throw new ModError(`The mod does not name "${target.hostname}" in "hosts"`);
  const verb = String(method).toUpperCase();
  if (!METHODS.includes(verb)) throw new ModError(`"${method}" is no method`);
  return { url: target, method: verb };
}
