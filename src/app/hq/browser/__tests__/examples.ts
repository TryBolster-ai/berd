import { newPage, type Page } from "../page";

/** A page that is open and has arrived. */
export const page = (id: string, more: Partial<Page> = {}): Page => ({
  ...newPage(id, "c1", { url: "https://example.com/" }),
  address: "https://example.com/",
  title: "Example",
  isAwake: true,
  ...more,
});

/** News as the app sends it when a page is somewhere. */
export const changed = (
  id: string,
  address: string,
  more: Partial<{
    title: string;
    loading: boolean;
    onItsWay: boolean;
    canGoBack: boolean;
    canGoForward: boolean;
  }> = {},
) => ({
  type: "changed" as const,
  page: id,
  address,
  title: "",
  loading: false,
  onItsWay: false,
  canGoBack: false,
  canGoForward: false,
  ...more,
});
