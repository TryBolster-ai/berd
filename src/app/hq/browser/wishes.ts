import type { HqKey } from "@/shared/api/browser";
import type { Page } from "./page";

/** Something that happened in a page and that whoever shows it has to act on. */
export interface PageWish {
  is: "opened" | HqKey;
  page: Page;
}

const listeners = new Set<(wish: PageWish) => void>();

/** A page opened another, or one of HQ's keys was pressed in it. `address` needs no answer:
    the bar of that page puts the cursor into its address field itself. */
export function onPageWish(listen: (wish: PageWish) => void): () => void {
  listeners.add(listen);
  return () => void listeners.delete(listen);
}

export function tellWish(wish: PageWish) {
  for (const listen of [...listeners]) listen(wish);
}
