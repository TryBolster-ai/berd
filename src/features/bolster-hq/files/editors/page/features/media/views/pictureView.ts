import { showPicture } from "../../inline/common/pictures";
import { el, nodeView } from "../../inline/common/nodeView";
import type { OpenPage } from "../../types";
import { openPicture } from "../state";
import { captionField } from "./caption";
import { resizeEdge } from "./resize";
import "./picture.css";

const SMALLEST = 0.1;
/** Close to the full width, people mean the full width. */
const SNAP = 0.97;

export const share = (width: unknown): number | null => {
  const part = Number(width);
  return part > 0 ? Math.min(1, Math.max(SMALLEST, part)) : null;
};

/** Which caption belongs to which block, for a menu that asks to write one. */
const captions = new WeakMap<HTMLElement, () => void>();
export const writeCaption = (dom: HTMLElement | null) =>
  dom && captions.get(dom)?.();

/** A picture: drag a side to resize it, double click to see it large. */
export const pictureView = (page: OpenPage) =>
  nodeView(page, (tools) => {
    const img = el("img");
    img.draggable = false;
    const note = el("div", "b-page-picture-note");
    const frame = el("div", "b-page-picture-frame", img, note);
    const caption = captionField(tools);
    const dom = el("figure", "b-page-picture", frame, caption.dom);
    let shown = "";
    let release = () => {};

    /** While an edge is dragged: the share of the line it has now, and the pixels it had. */
    let size = 0;
    let begin = 0;
    const setWidth = (width: number | null) => {
      frame.style.width = width ? `${width * 100}%` : "";
      dom.classList.toggle("has-size", width !== null);
    };
    const edge = (side: "left" | "right") =>
      resizeEdge({
        label: "Drag to resize",
        className: `is-${side}`,
        onStart: () => {
          begin = frame.offsetWidth;
          dom.classList.add("is-resizing");
        },
        onMove: ({ x }) => {
          // In the middle both sides move, so it grows twice as fast.
          const twice = (tools.node().attrs.align ?? "center") === "center";
          const by = (side === "left" ? -x : x) * (twice ? 2 : 1);
          const part = share((begin + by) / dom.offsetWidth) ?? SMALLEST;
          size = part > SNAP ? 1 : Math.round(part * 100) / 100;
          setWidth(size);
        },
        onEnd: () => {
          dom.classList.remove("is-resizing");
          tools.change({ width: size });
        },
        onReset: () => tools.change({ width: null }),
      });
    if (!page.readOnly) frame.append(edge("left"), edge("right"));

    const look = () => {
      const { blockId } = tools.node().attrs;
      if (blockId) openPicture(tools.editor, blockId);
    };
    img.addEventListener("dblclick", look);
    if (page.readOnly) {
      img.tabIndex = 0;
      img.addEventListener("click", look);
      img.addEventListener("keydown", (e) => e.key === "Enter" && look());
    }
    img.addEventListener("load", () => dom.classList.remove("is-loading"));
    captions.set(dom, caption.ask);

    return {
      dom,
      draw({ attrs }) {
        const src = String(attrs.src ?? "");
        if (src !== shown) {
          shown = src;
          const old = release;
          dom.classList.add("is-loading");
          note.textContent = "";
          release = showPicture(img, src, {
            onFail: () => {
              dom.classList.remove("is-loading");
              // One that someone else is still adding has an address only they have.
              note.textContent = src.startsWith("blob:")
                ? "Someone is adding this picture"
                : "This picture is not there any more";
            },
          });
          old();
        }
        img.alt = String(attrs.alt ?? attrs.title ?? "");
        dom.dataset.align = String(attrs.align ?? "center");
        setWidth(share(attrs.width));
        caption.draw();
      },
      destroy: () => {
        release();
        caption.destroy();
      },
    };
  });
