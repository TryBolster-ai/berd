import type { Viewer } from "@embedpdf/viewer-react";
import type { SearchHit } from "./viewerTypes";

/* Words in a PDF, to find them again. Where they are on the page is not kept,
   because pages are moved and turned. */

/** What a comment is about. */
export interface PdfAnchor {
  /** Counted from 1, as it was then. */
  page: number;
  quote: string;
}

export const isPdfAnchor = (anchor: unknown): anchor is PdfAnchor =>
  typeof (anchor as PdfAnchor | null)?.page === "number" &&
  typeof (anchor as PdfAnchor).quote === "string";

/** Every place where the words are, the one nearest to `page` first. Where a line
    ends does not matter, as nobody who quotes knows that. */
export async function findQuote(
  viewer: Viewer,
  quote: string,
  page = 1,
): Promise<SearchHit[]> {
  const text = quote.trim();
  if (!text) return [];
  const hits = await viewer.get("search").findAll(
    {
      text,
      ignoreWhitespace: true,
    },
    { snippets: false },
  );
  const away = (hit: SearchHit) => Math.abs(hit.pageIndex - (page - 1));
  return [...hits].sort((a, b) => away(a) - away(b));
}

/** How long a place stays lit up. */
const LIT_MS = 2_500;
let lit: ReturnType<typeof setTimeout> | undefined;

/** Goes there and lights the words up, or only to the page when they are gone. */
export async function showQuote(viewer: Viewer, { page, quote }: PdfAnchor) {
  const [hit] = await findQuote(viewer, quote, page);
  const search = viewer.get("search");
  if (!hit) return viewer.get("stage").goToPage(pageAt(viewer, page));
  // They are searching for something themselves, which stays as it is.
  if (search.getQuery() && !lit)
    return viewer.get("stage").reveal(hit.page, { rect: hit.bounds });
  clearTimeout(lit);
  await search.search({ text: quote.trim(), ignoreWhitespace: true });
  const same = search
    .listHits({ page: hit.page })
    .find((h) => h.start === hit.start);
  if (same) search.goToHit(same);
  lit = setTimeout(() => {
    lit = undefined;
    if (viewer.tryGet("search")?.getQuery()?.text === quote.trim())
      search.clear();
  }, LIT_MS);
}

/** The position of a page counted from 1, or of the last one. */
export const pageAt = (viewer: Viewer, page: number) =>
  Math.min(Math.max(1, page), viewer.documents.listPages().length) - 1;
