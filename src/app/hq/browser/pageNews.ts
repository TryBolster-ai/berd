import type { BrowserEvent } from "@/shared/api/browser";
import { isNowhere } from "./address";
import { newPage, type Page } from "./page";

/** What the open pages are after something was heard from the app. Everything it tells goes
    through here. The same list comes back when nothing is different, so that nothing is
    drawn again.

    News of a page that is closed or sleeps is old and changes nothing: it was on its way
    when the page was ended. */
export function applyNews(pages: Page[], event: BrowserEvent): Page[] {
  if (event.type === "opened") return withOpened(pages, event);
  const page = pages.find(({ id }) => id === event.page);
  if (!page?.isAwake) return pages;
  if (event.type === "closed") return pages.filter((p) => p !== page);
  const next = withNews(page, event);
  return next === page ? pages : pages.map((p) => (p === page ? next : p));
}

function withNews(page: Page, event: BrowserEvent): Page {
  switch (event.type) {
    case "changed": {
      const { type: _, page: __, ...news } = event;
      // The app also tells that loading ended after it told that it failed. Only a page
      // that arrived takes the message away, and what the person does themselves.
      const hasArrived =
        news.address !== page.address && !isNowhere(news.address);
      return { ...page, ...news, trouble: hasArrived ? null : page.trouble };
    }
    case "failed": {
      const { address, words } = event;
      return {
        ...page,
        loading: false,
        onItsWay: false,
        trouble: { is: "failed", address, words },
      };
    }
    case "cannotShow":
      return {
        ...page,
        loading: false,
        onItsWay: false,
        trouble: { is: "cannotShow", address: event.address },
      };
    default:
      return page;
  }
}

/** A page that another one opened, such as a window to sign in. It belongs to the same change
    and has no address before the first news of it. */
function withOpened(
  pages: Page[],
  { page: id, by }: { page: string; by: string },
) {
  const opener = pages.find((p) => p.id === by);
  if (!opener || pages.some((p) => p.id === id)) return pages;
  const opened: Page = {
    ...newPage(id, opener.changeId, { url: "about:blank" }),
    isAwake: true,
    loading: true,
    openedBy: by,
  };
  return [...pages, opened];
}
