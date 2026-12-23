import { embedFor } from "../../inline/common/embeds";
import { iconEl } from "../../inline/common/icons";
import { el, nodeView } from "../../inline/common/nodeView";
import { whenNear } from "../../inline/common/pictures";
import { openAddress, shortAddress } from "../../inline/links/addresses";
import type { OpenPage } from "../../types";
import { resizeEdge } from "./resize";
import "./web.css";

/* What the website may do in its frame: run, remember its own sign-in and open links in
   a new tab. Never move HQ itself to another address, and no camera or microphone. */
const ALLOWED = [
  "allow-scripts",
  "allow-popups",
  "allow-popups-to-escape-sandbox",
  "allow-forms",
  "allow-presentation",
];
const LEAST_HEIGHT = 100;

function frameFor(url: string): HTMLIFrameElement | null {
  const shown = embedFor(url);
  if (!shown) return null;
  const frame = el("iframe");
  frame.title = shown.name;
  /* `allow-same-origin` lets a site use its own storage. Never for a frame made from
     HTML here, which would then count as HQ. */
  frame.setAttribute(
    "sandbox",
    [...ALLOWED, ...(shown.src ? ["allow-same-origin"] : [])].join(" "),
  );
  frame.allow = "fullscreen; picture-in-picture; encrypted-media";
  // YouTube only plays when it knows which site it is on. The page stays private.
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  if (shown.src) frame.src = shown.src;
  else frame.srcdoc = shown.doc ?? "";
  return frame;
}

/** Another website shown in the page. Only those in common/embeds.ts. Any other address
    that got here, for example in an imported page, is shown as a link. */
export const embedView = (page: OpenPage) =>
  nodeView(page, (tools) => {
    const box = el("div", "b-embed-box");
    const dom = el("div", "b-embed", box);
    let shown: string | null = null;
    let stop = () => {};
    let height = 0;

    const size = () => {
      const { attrs } = tools.node();
      const own = Number(attrs.height);
      const known = embedFor(String(attrs.url ?? ""));
      box.style.height = own
        ? `${own}px`
        : known?.height
          ? `${known.height}px`
          : "";
      box.style.aspectRatio = !own && known?.ratio ? `1 / ${known.ratio}` : "";
    };
    const edge = resizeEdge({
      label: "Drag to resize",
      className: "is-bottom",
      onStart: () => {
        height = box.offsetHeight;
        dom.classList.add("is-resizing");
      },
      onMove: ({ y }) => {
        box.style.aspectRatio = "";
        box.style.height = `${Math.max(LEAST_HEIGHT, height + y)}px`;
      },
      onEnd: () => {
        dom.classList.remove("is-resizing");
        tools.change({ height: box.offsetHeight });
      },
      onReset: () => tools.change({ height: null }),
    });

    const link = (url: string) => {
      const open = el(
        "button",
        "b-file-line",
        iconEl("globe"),
        el("span", "b-file-line-name", shortAddress(url) || "No address yet"),
      );
      open.type = "button";
      open.addEventListener("click", () => openAddress(url));
      return open;
    };

    return {
      dom,
      draw({ attrs }) {
        const url = String(attrs.url ?? "");
        if (url !== shown) {
          shown = url;
          stop();
          const known = embedFor(url);
          dom.classList.toggle("is-link", !known);
          box.replaceChildren(
            known ? el("span", "b-embed-name", known.name) : link(url),
          );
          edge.remove();
          if (known && !page.readOnly) dom.append(edge);
          stop = known
            ? whenNear(box, () => {
                const frame = frameFor(url);
                if (frame) box.replaceChildren(frame);
              })
            : () => {};
        }
        size();
      },
      destroy: () => stop(),
    };
  });
