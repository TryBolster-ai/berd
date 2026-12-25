import { Channel, invoke } from "@tauri-apps/api/core";

/** Web pages that the desktop app lays over HQ's window. This file is the only place that asks
    the app for them. A page has its own web view: it reaches nothing of HQ's, and HQ gets
    nothing of it back but a picture and what its tab shows. Every error is a sentence for the
    person. */

/** What a page shows: an address, a text of HTML that has none, or a file on this computer
    (PDF and video). */
export type Target = { url: string } | { html: string } | { file: string };

export type Move = "back" | "forward" | "reload" | "stop" | { to: Target };

/** CSS pixels of HQ's own page, from its top left. `zoom` 1 is real size. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
}

/** `covered`: something of HQ lies over the page for a moment. It is hidden, and all in it goes
    on. `away`: another tab is in front, or the panel is shut. Hidden, silent, and it may ask
    the person nothing. */
export type Spot = { at: Place } | "covered" | "away";

/** What a picture is taken of: a page, or a part of HQ's own page. */
export type Shown = { page: string } | { part: Omit<Place, "zoom"> };

/** HQ's keys that were pressed while a page had the keyboard. */
export type HqKey =
  | "address"
  | "close"
  | "panel"
  | "browser"
  | "search"
  | "message";

export type BrowserEvent =
  | {
      type: "changed";
      page: string;
      /** What has arrived and is on screen, never where the page is only on its way to. */
      address: string;
      title: string;
      loading: boolean;
      /** The address that was asked for is what loads. A page can put a load of its own in the
          place of that one. */
      onItsWay: boolean;
      canGoBack: boolean;
      canGoForward: boolean;
    }
  | { type: "failed"; page: string; address: string; words: string }
  | { type: "opened"; page: string; by: string }
  | { type: "closed"; page: string }
  | { type: "cannotShow"; page: string; address: string }
  | { type: "hasKeyboard"; page: string }
  | { type: "key"; page: string; key: HqKey };

/** False where pages cannot be shown: in an ordinary browser, on a computer whose app cannot do
    it, and when the installed app is older than these screens. Everything else that goes wrong
    is an error, so that a broken app is not taken for an old one. A second call takes over from
    the first and closes every page. */
export async function connectBrowser(
  onEvent: (event: BrowserEvent) => void,
): Promise<boolean> {
  if (!window.__TAURI_INTERNALS__) return false;
  const events = new Channel<BrowserEvent>();
  events.onmessage = onEvent;
  try {
    return await invoke<boolean>("connect_browser", { events });
  } catch (error) {
    if (isUnknownCommand(error)) return false;
    throw error;
  }
}

/** Opens a page, or gives one that is open already the new target. */
export function openBrowserPage(
  page: string,
  target: Target,
  spot: Spot,
): Promise<void> {
  return inTurn(page, () =>
    invoke("open_browser_page", { page, target, spot }),
  );
}

export function placeBrowserPage(page: string, spot: Spot): Promise<void> {
  return inTurn(page, () => invoke("place_browser_page", { page, spot }));
}

export function moveBrowserPage(page: string, to: Move): Promise<void> {
  return inTurn(page, () => invoke("move_browser_page", { page, to }));
}

/** Gives a shown page the keyboard, as when the person pressed Return in the address field. */
export function focusBrowserPage(page: string): Promise<void> {
  return inTurn(page, () => invoke("focus_browser_page", { page }));
}

/** A PNG of what is visible, in the screen's own pixels. An error after two seconds when the
    page does not answer. It does not wait for its turn and holds nothing up, so a page that
    hangs can still be hidden and closed. */
export async function takePicture(of: Shown): Promise<Blob> {
  const png = await invoke<ArrayBuffer>("take_picture", { of });
  return new Blob([png], { type: "image/png" });
}

/** Closing one that is gone is fine. */
export function closeBrowserPage(page: string): Promise<void> {
  return inTurn(page, () => invoke("close_browser_page", { page }));
}

/** Everything websites stored is forgotten, sign-ins too, then the open pages load again. */
export async function clearBrowserData(): Promise<void> {
  await invoke("clear_browser_data");
}

/** The last thing asked of each page. The app works on calls side by side and may finish a
    later one first. A page that was put away right after it was moved could then stay on top
    of HQ. So what is asked of one page waits for what was asked of it before, also when that
    went wrong. Other pages do not wait. */
const lastAsked = new Map<string, Promise<unknown>>();

function inTurn(page: string, ask: () => Promise<void>): Promise<void> {
  const before = lastAsked.get(page);
  const asked = before ? before.then(ask, ask) : ask();
  lastAsked.set(page, asked);
  const forget = () => {
    if (lastAsked.get(page) === asked) lastAsked.delete(page);
  };
  asked.then(forget, forget);
  return asked;
}

/** Tauri has no code for it, only this sentence. */
function isUnknownCommand(error: unknown): boolean {
  return error === "Command connect_browser not found";
}
