import { create } from "zustand";
import type { Page } from "./page";

interface BrowserState {
  /** Whether this app can show pages. Undefined until it was asked. */
  has: boolean | undefined;
  /** In the order they were opened, of all changes. */
  pages: Page[];
  /** The page whose address field gets the cursor as soon as it is on screen. */
  wantsAddress: string | null;
}

/** Only in memory: addresses can hold sign-ins, and none of it should be on the disk. */
export const useBrowser = create<BrowserState>(() => ({
  has: undefined,
  pages: [],
  wantsAddress: null,
}));

export const pageOf = (id: string) =>
  useBrowser.getState().pages.find((page) => page.id === id);

/** Does nothing for a page that was closed meanwhile, so that a late answer does not bring it
    back. */
export const changePage = (id: string, patch: Partial<Page>) =>
  useBrowser.setState(({ pages }) => ({
    pages: pages.map((page) => (page.id === id ? { ...page, ...patch } : page)),
  }));

/** For a new page, and for the key that leads there from a page. */
export const askForAddress = (id: string) =>
  useBrowser.setState({ wantsAddress: id });
