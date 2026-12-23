import {
  type FilePlace,
  isThisHq,
  readFileLink,
} from "@/features/bolster-hq/files/links";
import { fileOf } from "@/features/bolster-hq/files/useFiles";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { isForNewTab, openHqFile } from "../common/files";

/* What may be a link in a page. Only the web and email: any other kind can start
   something on the computer of whoever clicks it. */

const ALLOWED = /^(https?:\/\/[^\s/]|mailto:[^\s])/i;

/** Nothing at all is not an address either. A link can come without one. */
export const isAllowedAddress = (url: unknown) =>
  typeof url === "string" && ALLOWED.test(url.trim());

/** An address of a kind that is not allowed, such as "file:" or "javascript:". */
export const isRefusedAddress = (typed: string) =>
  /^[a-z][a-z0-9+.-]*:\S*$/i.test(typed.trim()) && !toAddress(typed);

/**
 * The address someone means by what they typed, so "example.com/plan" and
 * "ann@example.com" work too. Null when it is not one.
 */
export function toAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^[^@/:]+@[^@/:]+\.[^@/:.]+$/.test(text)) return `mailto:${text}`;
  const hasKind = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text);
  const address = hasKind ? text : `https://${text}`;
  if (!isAllowedAddress(address)) return null;
  if (/^mailto:/i.test(address)) return address;
  try {
    const { hostname } = new URL(address);
    // "hello" is a word. "localhost" was written out in full on purpose.
    return hasKind || hostname.includes(".") ? address : null;
  } catch {
    return null;
  }
}

/** One web address and nothing else, as it is copied from a browser. */
export function loneAddress(text: string): string | null {
  const only = text.trim();
  if (!/^https?:\/\/\S+$/i.test(only)) return null;
  try {
    return new URL(only).href && only;
  } catch {
    return null;
  }
}

/** The file in HQ a link leads to, when it does. A link that was copied in the
    browser is the same file in the desktop app, which has another address. */
export function hqPlace(url: string): FilePlace | null {
  const place = readFileLink(url);
  if (!place) return null;
  return fileOf(place.fileId) || isThisHq(url) ? place : null;
}

/** Files open in HQ and websites in a tab of their own. With the key for a new tab,
    files open in one too. */
export function openAddress(url: string, click?: MouseEvent) {
  const place = hqPlace(url);
  if (place?.spot && !isForNewTab(click)) {
    // files/links.ts follows the address, also to a place in the file.
    const { hash } = new URL(url);
    if (window.location.hash === hash)
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    else window.location.hash = hash;
  } else if (place) openHqFile(place.fileId, click, place.spot ?? undefined);
  else if (isAllowedAddress(url)) void openExternalUrl(url);
}

/** An address as people read it: without "https://" and a "/" at the end. */
export const shortAddress = (url: string) =>
  url.replace(/^(https?:\/\/(www\.)?|mailto:)/i, "").replace(/\/$/, "");
