import { vi } from "vitest";
import type { BrowserEvent } from "@/shared/api/browser";

/* Stands in for `shared/api/browser.ts`, which needs the app. It notes what was asked in the
   order it was asked, and `tell` is what the app says. */

let listener: (event: BrowserEvent) => void = () => {};
export const tell = (event: BrowserEvent) => listener(event);

/** What was asked, as [what, page, more]. */
export const asked: unknown[][] = [];
const note = (what: string) =>
  vi.fn(async (...more: unknown[]) => void asked.push([what, ...more]));

export const connectBrowser = vi.fn(
  async (onEvent: (event: BrowserEvent) => void) => {
    listener = onEvent;
    return true;
  },
);
export const openBrowserPage = note("open");
export const placeBrowserPage = note("place");
export const moveBrowserPage = note("move");
export const focusBrowserPage = note("focus");
export const closeBrowserPage = note("close");
export const clearBrowserData = note("clear");
export const takePicture = vi.fn(async (_of: unknown) => new Blob(["png"]));
