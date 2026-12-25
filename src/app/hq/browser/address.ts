/* What people type and what pages are called. Nothing here opens anything: the app has its
   own rules for where a page may go, and they hold whatever is let through here. */

/** The page is on this computer, such as the app that is being worked on. */
const HERE = /^(localhost|.+\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\])$/;

/** These have no certificate as a rule, so they are opened without encryption. */
const PLAIN =
  /^(localhost|([\w-]+\.)+(localhost|local)|\d{1,3}(\.\d{1,3}){3}|\[[\da-f:]+\])(:\d+)?$/i;

/** A name with a dot and an ending of letters, such as example.com. */
const NAME = /^([\p{L}\d]([\p{L}\d-]*[\p{L}\d])?\.)+\p{L}[\p{L}\d-]+(:\d+)?$/u;

const MOST_LETTERS = 80;

function read(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** WebKit's empty page, or none yet. */
export const isNowhere = (address: string) =>
  !address || address === "about:blank";

export const isWeb = (address: string) => /^https?:/i.test(address);

export const hostOf = (address: string) =>
  isWeb(address) ? read(address)?.host : undefined;

/** The address somebody means, or null when it is none. It is not looked up: words that were
    typed into the wrong field would otherwise go to a company that runs a search engine.
    A single word with a port is only taken for this computer; `http://` before it says that
    another one in the office is meant. */
export function addressOf(typed: string): string | null {
  const text = typed.trim();
  if (/^https?:\/\//i.test(text)) return read(text)?.href ?? null;
  if (/\s/.test(text)) return null;
  const [host] = text.split(/[/?#]/);
  if (PLAIN.test(host)) return read(`http://${text}`)?.href ?? null;
  if (NAME.test(host)) return read(`https://${text}`)?.href ?? null;
  return null;
}

/** For the message to the agent. On this computer host and path, at most 80 letters. Elsewhere
    the host alone: a path can be a secret, as in a link to reset a password. What the page
    could have written itself, such as the part after `?`, is never in it. */
export function shortAddress(address: string): string {
  const url = read(address);
  if (!url || !isWeb(address)) return "";
  if (!HERE.test(url.hostname)) return url.host;
  const short = url.host + url.pathname.replace(/\/$/, "");
  return short.length > MOST_LETTERS
    ? `${short.slice(0, MOST_LETTERS - 1)}…`
    : short;
}

/** What the message to the agent calls a page. One that a website made itself (`blob:`) goes by
    that website, and one without an address is "a web page". The title is no way out: the page
    wrote it, and would then have a sentence of its own in what the person sends. */
export function nameForAgent(address: string): string {
  const url = read(address);
  const from = url?.protocol === "blob:" ? url.origin : address;
  return shortAddress(from) || "a web page";
}

/** Whether two addresses are the same page, so that a link to one that is open comes to the
    front instead of opening it twice. Apart from a slash at the end, and localhost is
    127.0.0.1. */
export function sameAddress(a: string, b: string): boolean {
  return plainly(a) === plainly(b);
}

function plainly(address: string) {
  const url = read(address);
  if (!url || !isWeb(address)) return address;
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  url.pathname = url.pathname.replace(/\/$/, "");
  return url.href;
}

/** For the address field while nobody types in it. The panel can be narrow, so what is the
    same everywhere is left out and the host comes first. `http://` stays for other computers,
    because there it says that everybody on the way can read along. A name before an @ is
    taken out: `https://bank.com@example.com` is example.com and should look like it. */
export function readableAddress(address: string): string {
  const url = read(fullAddress(address));
  if (!url || !isWeb(address)) return fullAddress(address);
  const isPlain = url.protocol === "http:" && !HERE.test(url.hostname);
  return url.href
    .slice(isPlain ? 0 : `${url.protocol}//`.length)
    .replace(/^([^?#/]+)\/$/, "$1");
}

/** All of it, for whoever wants to copy or change it. */
export function fullAddress(address: string): string {
  if (isNowhere(address)) return "";
  const url = read(address);
  if (!url || !isWeb(address)) return address;
  url.username = "";
  url.password = "";
  return url.href;
}
