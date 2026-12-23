/* While the small window with the numbers of a chart is open, in a document or in slides.

   The editor neither sent nor took in anything then. A download waited for the window, and
   somebody who opened the file in the meantime found every line that was written before
   locked. Now everything outside of the window goes on as always.

   The numbers themselves are noted, all in one step, when the window closes. Until then only
   this person sees the chart change. Before, the file already said "Saved", and closing the
   tab lost them. */

/** What looks whether the window is open, and did nothing when it was: whether this is a
    moment to send, and what comes round all the time to send and to take in. */
const WAITING = ["_saveCheck", "_autoSaveInner"];

export function createChartData({ core, frame, document }) {
  let isChanged = false;

  for (const name of WAITING) {
    const work = core[name];
    core[name] = function (...what) {
      const isOpen = this.isOpenedFrameEditor;
      this.isOpenedFrameEditor = false;
      try {
        return work.apply(this, what);
      } finally {
        this.isOpenedFrameEditor = isOpen;
      }
    };
  }

  // Each new number, only for showing it.
  const show = document.UpdateChart;
  document.UpdateChart = function (...what) {
    isChanged = true;
    return show.apply(this, what);
  };
  // What the window hands over as it closes.
  const note = core.asc_editChartDrawingObject;
  core.asc_editChartDrawingObject = function (...what) {
    try {
      return note.apply(this, what);
    } finally {
      isChanged = false;
    }
  };

  return {
    /** Whether the window has numbers that are not noted yet. */
    isChanged: () => isChanged,
    /** Closes it as its own button does, so that they are. */
    finish() {
      if (isChanged)
        (frame.DE ?? frame.PE)
          .getController("Common.Controllers.ExternalDiagramEditor")
          .handler();
    },
  };
}
