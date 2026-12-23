import { TextSelection } from "@tiptap/pm/state";
import { el, nodeView, type ViewTools } from "../../inline/common/nodeView";
import { whenNear } from "../../inline/common/pictures";
import type { OpenPage } from "../../types";
import { mediaState } from "../state";
import { drawFormula } from "./draw";

/** Opens the field for a formula. It is saved once, when that closes, so others see
    the old one until it is finished and one undo takes the change back. Who only looked
    changes nothing, also when someone else wrote another formula meanwhile. One that
    stays empty goes away again. */
function edit(tools: ViewTools, dom: HTMLElement, isBlock: boolean) {
  const { editor } = tools;
  const before = String(tools.node().attrs.latex ?? "");
  mediaState.set(editor, {
    formula: {
      dom,
      isBlock,
      latex: before,
      done: (latex, after) => {
        const pos = tools.at();
        if (pos === undefined || editor.isDestroyed) return;
        const { tr } = editor.state;
        const node = tools.node();
        const text = latex.trim();
        const now = text === before.trim() ? node.attrs.latex : text;
        if (!now) tr.delete(pos, pos + node.nodeSize);
        else if (now !== node.attrs.latex)
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex: now });
        const end = tr.mapping.map(pos + node.nodeSize);
        if (after)
          tr.setSelection(
            TextSelection.near(
              tr.doc.resolve(Math.min(end, tr.doc.content.size)),
            ),
          );
        editor.view.dispatch(tr);
        if (after) editor.view.focus();
      },
    },
  });
}

/** A formula in a line or on its own. Click to change it. */
export const formulaView = (page: OpenPage, isBlock: boolean) =>
  nodeView(page, (tools) => {
    const dom: HTMLElement = isBlock
      ? el("div", "b-formula is-block")
      : el("span", "b-formula");
    dom.setAttribute("role", "img");
    let shown: string | null = null;
    let stop = () => {};
    if (!page.readOnly)
      dom.addEventListener("click", (e) => {
        if (!e.shiftKey) edit(tools, dom, isBlock);
      });
    return {
      dom,
      draw({ attrs }) {
        const latex = String(attrs.latex ?? "");
        if (latex === shown) return;
        shown = latex;
        stop();
        dom.setAttribute("aria-label", latex || "Empty formula");
        dom.classList.toggle("is-empty", !latex);
        // Its source until it is drawn, as long as the drawing will be.
        dom.textContent = latex || "New formula";
        if (latex)
          stop = whenNear(dom, () => {
            drawFormula(dom, latex, isBlock).catch(() => {});
          });
      },
      destroy: () => {
        stop();
        if (mediaState.get(tools.editor).formula?.dom === dom)
          mediaState.set(tools.editor, { formula: null });
      },
    };
  });
