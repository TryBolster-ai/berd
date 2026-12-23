import type { Viewer } from "@embedpdf/viewer-react";
import type { LastingEngine } from "./lastingEngine";

/** Text counts as written after this pause, also when they stay in the field. */
const TYPING_MS = 1_000;

/** The bytes of the PDF as it is on screen, with everything this person did. They can
    still be read for a moment after the viewer is gone. */
export function createScreenBytes(
  viewer: () => Viewer | null,
  engine: LastingEngine,
) {
  let isClosed = false;
  let kept: Promise<Blob> | null = null;
  let typed: ReturnType<typeof setTimeout> | null = null;

  const readNow = async () => {
    const open = viewer();
    if (!open) throw new Error("The PDF is not open");
    const bytes = await (isClosed
      ? // The viewer goes before it could answer.
        engine.read(open.documents.getActiveId() ?? "")
      : open.documents.download());
    return new Blob([bytes as Uint8Array<ArrayBuffer>]);
  };
  const read = () => kept ?? readNow();

  return {
    read,

    /** Call while someone types. Reading makes the viewer take in what is typed so
        far, and it then tells of that as of any other change. */
    typing() {
      if (typed) clearTimeout(typed);
      typed = setTimeout(() => {
        typed = null;
        void read().catch(() => {});
      }, TYPING_MS);
    },
    /** Whether the viewer has not told of something they typed. */
    isTyping: () => typed !== null,

    /** Call while the viewer is still there. */
    close() {
      isClosed = true;
      if (typed) clearTimeout(typed);
    },
    /** Reads them now, for saves that can only be made later. */
    keep() {
      kept ??= readNow();
      // Whoever saves them hears about it.
      kept.catch(() => {});
    },
  };
}
