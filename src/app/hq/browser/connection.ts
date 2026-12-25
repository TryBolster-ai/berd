import { type BrowserEvent, connectBrowser } from "@/shared/api/browser";
import { useBrowser } from "./store";

const CANNOT = "HQ cannot show pages on this computer";

let asking: Promise<void> | undefined;
let hear: (event: BrowserEvent) => void = () => {};

/** Who gets the news of the pages. There is one, `pages.ts`. */
export function onNews(listen: (event: BrowserEvent) => void) {
  hear = listen;
}

/** Waits until the app is ready to show pages, and fails with a sentence for the person where
    it cannot. It is asked once: asking again would close every page. Only when the asking
    itself went wrong it is tried anew, because that says nothing about the app. */
export function connected(): Promise<void> {
  asking ??= connectBrowser((event) => hear(event)).then(
    (has) => {
      useBrowser.setState({ has });
      if (!has) throw new Error(CANNOT);
    },
    (error) => {
      useBrowser.setState({ has: false });
      asking = undefined;
      throw error;
    },
  );
  return asking;
}

/** The answer is in the store. Whoever only asks does not care why it is no. */
export const askWhetherItCan = () => void connected().catch(() => {});
