import { turnBySwipe } from "./swipes.js";

/* The editors on a phone.

   CryptPad leaves the editors' own app for phones out of its build, so these are the ones
   for a desk, made to fit: no menus at the sides, no rulers, and the buttons only for
   somebody who is editing. In a document the lines end where the screen does, so nobody
   has to push the page left and right to read. Slides have their row of small ones below.

   All of this is only on this screen. What is saved and what others see stays the same. */

const MM = 25.4 / 96;
/** Beside the page: its edges and the scrollbar. */
const BESIDE = 44;
/** Less than this, as beside an open panel on a small laptop, and the column of small slides
    took so much that the slide itself was the size of a stamp. */
const TIGHT = 600;
/** AscCommon.thumbnailsPositionMap */
const [LEFT, BELOW] = [0, 2];

export function createNarrow({ kind, core, frame }) {
  const { body } = frame.document;
  let isNarrow = false;
  let isTight = false;
  let width = 0;

  const document = () => core.WordControl.m_oLogicDocument;
  const reflow = () => {
    width = frame.innerWidth;
    const size = [width - BESIDE, frame.innerHeight].map((px) => px * MM);
    document().SetDocumentReadMode(...size, 1);
    core.zoomFitToWidth();
  };
  const smallSlidesBelow = (on) => {
    core.asc_SetThumbnailsPosition(on ? BELOW : LEFT);
    core.zoomFitToPage();
  };
  const arrange = {
    document(on) {
      core.asc_SetViewRulers(!on);
      if (on) return reflow();
      document().SetDocumentPrintMode();
      core.zoom100();
    },
    sheet() {},
    slides(on) {
      core.asc_SetViewRulers(!on);
      core.asc_ShowNotes(!on);
      smallSlidesBelow(on || isTight);
    },
  }[kind];

  // Not when only the height changed, as it does each time the phone's keyboard comes up.
  frame.addEventListener("resize", () => {
    if (isNarrow && kind === "document" && width !== frame.innerWidth) reflow();
  });

  if (kind === "slides") {
    // Also on a desk. Only when it changes, because people can choose where they want them.
    const lookHowWide = () => {
      if (frame.innerWidth < TIGHT === isTight) return;
      isTight = !isTight;
      if (!isNarrow) smallSlidesBelow(isTight);
    };
    frame.addEventListener("resize", lookHowWide);
    lookHowWide();
    const isReading = () => body.classList.contains("hq-looking");
    turnBySwipe({ core, frame, isOn: () => isNarrow && isReading() });
  }

  return {
    /** HQ says when: beside an open panel this frame can be small on a desk as well. */
    set(on) {
      if (on === isNarrow) return;
      isNarrow = on;
      body.classList.toggle("hq-narrow", on);
      // The editor measures itself again without the menus.
      frame.dispatchEvent(new frame.Event("resize"));
      arrange(on);
    },
    /** For a PDF, whose pages are those of the file and not those of the phone. */
    async asPages(work) {
      if (!isNarrow || kind !== "document") return work();
      document().SetDocumentPrintMode();
      try {
        return await work();
      } finally {
        reflow();
      }
    },
  };
}
