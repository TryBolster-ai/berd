import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  type BrowserEvent,
  clearBrowserData,
  closeBrowserPage,
  type Move,
  moveBrowserPage,
  openBrowserPage,
  type Target,
} from "@/shared/api/browser";
import { newId } from "@/features/bolster-hq/lib/ids";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { wordsOf } from "../failure";
import { hostOf } from "./address";
import { whoSleeps } from "./awake";
import { askWhetherItCan, connected, onNews } from "./connection";
import { letGo } from "./keyboard";
import {
  hasOneBefore,
  isEmpty,
  newPage,
  type Page,
  toLoadAgain,
  toTryAgain,
} from "./page";
import { applyNews } from "./pageNews";
import { forgetSpot, isOnScreen, spotOf } from "./spots";
import { askForAddress, changePage, pageOf, useBrowser } from "./store";
import { tellWish } from "./wishes";

/* The open pages, in memory: what the person and the panel do with them. What the app tells
   of them goes through `pageNews.ts`. */

export type { Page } from "./page";
export { onPageWish } from "./wishes";

/** The one shown last is at the end. */
let shown: string[] = [];

/** In the order they were opened. The page of Preview is one of them. */
export const usePages = (changeId: string): Page[] =>
  useBrowser(
    useShallow(({ pages }) => pages.filter((p) => p.changeId === changeId)),
  );

export const usePage = (id: string): Page | undefined =>
  useBrowser(({ pages }) => pages.find((p) => p.id === id));

/** Whether pages can be shown here. Undefined while it is asked. */
export function useHasBrowser(): boolean | undefined {
  useEffect(askWhetherItCan, []);
  return useBrowser(({ has }) => has);
}

/** Opens a page and gives its id. It loads out of sight until a `PageView` shows it. One that
    is open already gets the new target. An empty one (`about:blank`) waits for an address,
    and the cursor goes into its field. */
export function openPage(
  changeId: string,
  target: Target,
  id = newId("web"),
): string {
  if (pageOf(id)) movePage(id, { to: target });
  else {
    const page = newPage(id, changeId, target);
    useBrowser.setState(({ pages }) => ({ pages: [...pages, page] }));
    if (isEmpty(page)) askForAddress(id);
    else wake(id);
  }
  return id;
}

/** `reload` is also "Try again": it loads what did not open, and not the page before it. Back
    from a page that did not open is the one before it, which is still there. */
export function movePage(id: string, to: Move) {
  const page = pageOf(id);
  if (!page) return;
  if (typeof to === "object") {
    changePage(id, {
      target: to.to,
      trouble: null,
      onItsWay: "url" in to.to,
    });
    // What was there before is not what it wakes up with.
    if (!page.isAwake) changePage(id, { address: "", title: "" });
  } else if (page.trouble?.is === "failed") {
    if (to === "reload") return movePage(id, { to: toTryAgain(page) });
    if (to === "back" && hasOneBefore(page)) return forgetTrouble(id);
  }
  if (!page.isAwake) return wake(id);
  forgetTrouble(id);
  connected()
    .then(() => moveBrowserPage(id, to))
    .catch((error) => sayWhy(id, error));
}

/** The person has read it. */
export const forgetTrouble = (id: string) => changePage(id, { trouble: null });

export const setWide = (id: string, isWide: boolean) =>
  changePage(id, { isWide });

export function closePage(id: string) {
  if (!pageOf(id)) return;
  useBrowser.setState(({ pages }) => ({
    pages: pages.filter((page) => page.id !== id),
  }));
  end(id);
}

export function closePagesOf(changeId: string) {
  for (const page of useBrowser.getState().pages)
    if (page.changeId === changeId) closePage(page.id);
}

/** Everything websites stored, sign-ins too, of every page. The app loads the open ones
    again. */
export async function clearPageData() {
  await connected();
  await clearBrowserData();
}

/** Loads a page that sleeps, and counts it as the one that was shown last. */
export function wake(id: string) {
  const page = pageOf(id);
  if (!page || isEmpty(page)) return;
  shown = [...shown.filter((other) => other !== id), id];
  if (!page.isAwake) load(page);
  letOthersSleep();
}

function load(page: Page) {
  const { id } = page;
  const target = toLoadAgain(page);
  changePage(id, { target, isAwake: true, loading: true, trouble: null });
  connected()
    .then(() => openBrowserPage(id, target, spotOf(id)))
    .catch((error) => {
      sayWhy(id, error);
      changePage(id, { isAwake: false });
    });
}

/** What the app refused, said in the place of the page. */
function sayWhy(id: string, error: unknown) {
  const page = pageOf(id);
  if (!page) return;
  const { target, address } = page;
  changePage(id, {
    loading: false,
    onItsWay: false,
    trouble: {
      is: "failed",
      address: "url" in target ? target.url : address,
      words: wordsOf(error),
    },
  });
}

function letOthersSleep() {
  const awake = shown.filter((id) => pageOf(id)?.isAwake);
  for (const id of whoSleeps(awake, isOnScreen)) {
    changePage(id, {
      isAwake: false,
      loading: false,
      onItsWay: false,
      canGoBack: false,
      canGoForward: false,
    });
    end(id);
  }
}

function forget(id: string) {
  shown = shown.filter((other) => other !== id);
  forgetSpot(id);
}

/** Closes it in the app. */
function end(id: string) {
  forget(id);
  // It is as good as closed when the app does not have it.
  connected()
    .then(() => closeBrowserPage(id))
    .catch(() => {});
}

function externalSignInUrl(address: string): string | null {
  try {
    const parsed = new URL(address);
    const wrapped = parsed.searchParams.get("hq_open_external");
    if (wrapped) {
      const target = new URL(wrapped);
      if (
        target.protocol === "https:" &&
        target.host === "accounts.google.com"
      ) {
        return target.href;
      }
    }
    if (
      hostOf(address) === "accounts.google.com" &&
      parsed.pathname.startsWith("/o/oauth2/")
    ) {
      return address;
    }
  } catch {
    return null;
  }
  return null;
}

function hearNews(event: BrowserEvent) {
  useBrowser.setState(({ pages }) => ({ pages: applyNews(pages, event) }));
  const page = pageOf(event.page);
  switch (event.type) {
    case "changed": {
      // Preview sign-in popups on Google cannot use macOS passkeys inside WKWebView, so hand
      // the stateless OAuth URL straight to the person's own browser and return to Preview.
      // Previously handing off a post-redirect /v3/signin URL failed in Chrome because Google
      // bound its session cookie to WKWebView during the /o/oauth2/v2/auth redirect.
      const external = page?.openedBy?.startsWith("preview:")
        ? externalSignInUrl(event.address)
        : null;
      if (page && external) {
        void openExternalUrl(external);
        closePage(page.id);
      }
      return;
    }
    case "opened":
      // Whoever opened it was closed at the same moment. Nobody would ever see it.
      if (!page) return end(event.page);
      wake(page.id);
      return tellWish({ is: "opened", page });
    case "closed":
      if (!page) forget(event.page);
      return;
    case "hasKeyboard":
      return letGo();
    case "key":
      if (!page) return;
      if (event.key === "address") askForAddress(page.id);
      return tellWish({ is: event.key, page });
  }
}
onNews(hearNews);
