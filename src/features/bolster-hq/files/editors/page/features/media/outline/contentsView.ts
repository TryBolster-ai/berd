import { showBlock } from "../../blocks/spots";
import { el, nodeView } from "../../inline/common/nodeView";
import type { OpenPage } from "../../types";
import { watchHeadings } from "./headings";

/** The headings of the page as a list to go to them, kept up to date by itself. */
export const contentsView = (page: OpenPage) =>
  nodeView(page, ({ editor }) => {
    const dom = el("nav", "b-contents");
    dom.setAttribute("aria-label", "Contents");
    const stop = watchHeadings(editor, (headings) => {
      const lines = headings.map(({ id, text, depth }) => {
        const line = el("button", "b-contents-line", text);
        line.type = "button";
        line.style.setProperty("--depth", String(depth));
        line.addEventListener("click", () => showBlock(editor, id));
        return line;
      });
      dom.replaceChildren(
        ...(lines.length
          ? lines
          : [el("p", "b-contents-empty", "Headings you add show here")]),
      );
    });
    return { dom, draw: () => {}, destroy: stop };
  });
