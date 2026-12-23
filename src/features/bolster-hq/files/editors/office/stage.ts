/* Where the editors' frame is on the page.

   A browser throws a frame away as soon as it is taken out of the page or moved within
   it. The frame of a file has to outlive the file's screen for a moment, until all that
   was typed has arrived and is saved. So it is not inside that screen: it lies above it,
   in the same place, and is hidden when somebody goes elsewhere in HQ.

   Everything else that opens over the file, such as menus and dialogs, is above it. */

const ABOVE_THE_FILE = "1";
/** "allow-same-origin" keeps the frame on its own address, which is not HQ's. */
const ALLOWED =
  "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads";
const ROOT = ".bolster-hq-root";
/** Their first page is a few kilobytes. An address where a firewall says nothing kept
    people waiting for as long as their browser had patience, which is minutes. */
const LONGEST_MS = 20_000;

export const hqRoot = () =>
  document.querySelector<HTMLElement>(ROOT) ?? document.body;

export type Stage = ReturnType<typeof createStage>;

export function createStage(title: string) {
  const box = document.createElement("div");
  Object.assign(box.style, {
    position: "fixed",
    zIndex: ABOVE_THE_FILE,
    visibility: "hidden",
  });
  /** For what HQ shows over the editor, such as a notice. React fills it. */
  const over = document.createElement("div");
  box.append(over);
  hqRoot().append(box);

  let stopFollowing = () => {};
  /** A drag that began outside, on the edge of a panel, would end when it comes over
      the frame, because the frame gets the mouse. */
  const start = ({ target }: PointerEvent) => {
    if (!box.contains(target as Node)) box.style.pointerEvents = "none";
  };
  const end = () => {
    box.style.pointerEvents = "";
  };
  window.addEventListener("pointerdown", start, true);
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);

  return {
    over,
    /** Adds a frame and waits until its page is there. Throws when it does not come. */
    async load(address: string) {
      const frame = document.createElement("iframe");
      frame.title = title;
      frame.src = address;
      // What the editors need of the browser. Nothing else is handed on.
      frame.allow = "clipboard-read; clipboard-write; fullscreen";
      // Above all it may not send the whole tab somewhere else.
      frame.setAttribute("sandbox", ALLOWED);
      Object.assign(frame.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        border: "0",
      });
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          frame.remove();
          reject(new Error("The editor could not be reached."));
        }, LONGEST_MS);
        frame.addEventListener(
          "load",
          () => {
            clearTimeout(timer);
            resolve(null);
          },
          { once: true },
        );
        box.insertBefore(frame, over);
      });
      return frame;
    },

    /** Lies above this element from now on, wherever it goes. */
    follow(place: HTMLElement) {
      stopFollowing();
      const lay = () => {
        const { left, top, width, height } = place.getBoundingClientRect();
        Object.assign(box.style, {
          left: `${left}px`,
          top: `${top}px`,
          width: `${width}px`,
          height: `${height}px`,
        });
      };
      const sizes = new ResizeObserver(lay);
      sizes.observe(place);
      window.addEventListener("resize", lay);
      lay();
      box.style.visibility = "visible";
      box.inert = false;
      stopFollowing = () => {
        sizes.disconnect();
        window.removeEventListener("resize", lay);
      };
    },
    /** The editor goes on working where nobody sees it. */
    hide() {
      stopFollowing();
      box.style.visibility = "hidden";
      box.inert = true;
    },
    remove() {
      stopFollowing();
      window.removeEventListener("pointerdown", start, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      box.remove();
    },
  };
}
