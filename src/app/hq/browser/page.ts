import type { Target } from "@/shared/api/browser";
import { isNowhere, isWeb, shortAddress } from "./address";

/** One web page in the panel, as far as HQ knows it. All of it comes from the app or from the
    person. HQ gets nothing else of a page. */
export interface Page {
  id: string;
  changeId: string;
  /** What it was last asked to show. */
  target: Target;
  /** Where it is, never where it is only going. Empty until something has arrived. */
  address: string;
  /** Written by the page itself, so it is shown as plain text and nothing is decided by it. */
  title: string;
  loading: boolean;
  /** The address the person asked for is what loads, so it may stand there already. */
  onItsWay: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  trouble:
    | null
    | { is: "failed"; address: string; words: string }
    | { is: "cannotShow"; address: string };
  /** Shown as on a computer's screen instead of in the panel's own width. */
  isWide: boolean;
  /** The app holds it. One that sleeps is only an address here, and loads again when it is
      shown. */
  isAwake: boolean;
  /** The page that opened this one (e.g. a sign-in popup from Preview). */
  openedBy?: string;
}

export const newPage = (
  id: string,
  changeId: string,
  target: Target,
): Page => ({
  id,
  changeId,
  target,
  address: "",
  title: "",
  loading: false,
  onItsWay: false,
  canGoBack: false,
  canGoForward: false,
  trouble: null,
  isWide: false,
  isAwake: false,
});

const urlOf = (target: Target) => ("url" in target ? target.url : "");

/** Nobody has said yet what it should show. The app does not hear of such a page: it would
    only lay a white sheet over HQ. */
export const isEmpty = ({ address, target, isAwake }: Page) =>
  !isAwake && "url" in target && isNowhere(target.url) && isNowhere(address);

/** Nothing of a website is on screen, so a message of HQ's takes the whole place. */
export const hasNothingToShow = ({ address, trouble }: Page) =>
  trouble?.is === "failed" ||
  (trouble?.is === "cannotShow" && isNowhere(address));

/** What did not open came after a page that is still there, so Back can show that one. */
export const hasOneBefore = ({ address, trouble }: Page) =>
  trouble?.is === "failed" &&
  trouble.address !== address &&
  !isNowhere(address);

/** What brings it back: where the person was, else what was asked first. A file or a text of
    HTML has no address that could be opened. */
export const toLoadAgain = ({ address, target }: Page): Target =>
  isWeb(address) ? { url: address } : target;

/** What "Try again" loads: what did not open, and not the page before it. */
export const toTryAgain = ({ trouble, target }: Page): Target =>
  trouble && isWeb(trouble.address) ? { url: trouble.address } : target;

/** The address the person's own browser gets for it, or undefined for one it cannot open. */
export const addressOutside = (page: Page) =>
  [
    hasNothingToShow(page) ? page.trouble?.address : "",
    page.address,
    urlOf(page.target),
  ].find((address) => address && isWeb(address));

/** What it is called in its tab and by a screen reader. */
export const pageName = ({ title, address, target }: Page) =>
  title.trim() ||
  shortAddress(address) ||
  shortAddress(urlOf(target)) ||
  ("file" in target && target.file.split("/").pop()) ||
  "New page";
