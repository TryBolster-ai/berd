import type { Viewer } from "@embedpdf/viewer-react";
import { useEffect, useRef } from "react";
import { followSpots } from "../../links";
import { sayWhereIAm } from "../../screen/presence";
import { type FileSelection, openFileActions } from "../../screen/useOpenFile";
import { carryOut } from "./operations";
import { isPdfAnchor, pageAt, showQuote } from "./quotes";
import { textOf } from "./textOf";

/** "page=3", in links and to say where someone is. */
export const spotOf = (page: number) => `page=${page}`;
const pageIn = (spot: string | null) =>
  Number(/^page=(\d+)$/.exec(spot ?? "")?.[1]) || null;

/** A comment on a whole page is about how it starts. */
const LONGEST_QUOTE = 2_000;

/** What the panels beside the PDF can ask of it, once it is open. */
export function usePdfHandle({
  fileId,
  opened,
  flush,
}: {
  fileId: string;
  /** Null until it is, and for a PDF that is only looked at beside something else. */
  opened: { viewer: Viewer } | null;
  flush: () => Promise<void>;
}) {
  /** Read when someone has selected it, because the panels want it at once. */
  const selected = useRef<FileSelection | null>(null);

  useEffect(() => {
    if (!opened) return;
    const { viewer } = opened;
    const stage = viewer.get("stage");
    const selection = viewer.get("selection");
    const goTo = (page: number | null) => {
      if (page) stage.goToPage(pageAt(viewer, page));
    };

    const read = async () => {
      const [first] = selection.listSelectedPages();
      const text = (await selection.readText().catch(() => "")).trim();
      if (!first || !text) return;
      const quote = text.slice(0, LONGEST_QUOTE);
      const page = viewer.documents.getPageIndex(first) + 1;
      selected.current = { text: quote, anchor: { page, quote } };
    };
    const here = () => sayWhereIAm(spotOf(stage.getCurrentPageIndex() + 1));
    here();
    const stops = [
      followSpots(fileId, (spot) => goTo(pageIn(spot))),
      selection.onCommitted(() => void read()),
      selection.onCleared(() => {
        selected.current = null;
      }),
      stage.onPageChanged(here),
      openFileActions.register({
        selection: () => selected.current,
        read: () => textOf(viewer),
        flush,
        goTo: (anchor) => {
          if (isPdfAnchor(anchor)) void showQuote(viewer, anchor);
        },
        follow: ({ state }) => goTo(pageIn(state)),
        apply: (operations) => carryOut(viewer, operations),
      }),
    ];
    return () => {
      selected.current = null;
      for (const stop of stops) stop();
    };
  }, [fileId, opened, flush]);

  return selected;
}
