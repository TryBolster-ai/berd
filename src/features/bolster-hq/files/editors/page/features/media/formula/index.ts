import { type Editor, Extension, InputRule } from "@tiptap/core";
import type { PageFeature } from "../../types";
import { blockById, putBlock } from "../../inline/common/blocks";
import { FormulaForm } from "./FormulaForm";
import { formulaView } from "./formulaView";
import "./formula.css";

/** Opens the field of a formula that was just made. */
const open = (editor: Editor, pos: number) => {
  const dom = editor.view.nodeDOM(pos);
  if (dom instanceof HTMLElement) dom.click();
};

/** The selected words become a formula. Without a selection there is a new one. */
function putFormula(editor: Editor): boolean {
  const { state, view } = editor;
  const { $from, $to, from, to } = state.selection;
  const type = state.schema.nodes.inlineMath;
  if (!$from.sameParent($to) || !$from.parent.inlineContent) return false;
  if ($from.parent.type.spec.code) return false;
  const latex = state.doc.textBetween(from, to);
  view.dispatch(state.tr.replaceWith(from, to, type.create({ latex })));
  open(editor, from);
  return true;
}

const FormulaKeys = Extension.create({
  name: "pageFormulas",
  addCommands() {
    return {
      putFormula:
        () =>
        ({ editor, dispatch }) =>
          dispatch ? later(() => putFormula(editor)) : true,
    };
  },
  addInputRules() {
    return [blockRule(this.editor)];
  },
  addKeyboardShortcuts() {
    return { "Mod-Shift-e": () => putFormula(this.editor) };
  },
});

/** After the command, because it opens a form and that needs the page as it is then. */
const later = (work: () => void) => {
  queueMicrotask(work);
  return true;
};

const blockRule = (editor: Editor) =>
  new InputRule({
    find: /^\$\$\$$/,
    handler: ({ state, range }) => {
      state.tr.delete(range.from, range.to);
      later(() => putBlockFormula(editor));
    },
  });

function putBlockFormula(editor: Editor) {
  const id = putBlock(editor, { type: "blockMath", attrs: { latex: "" } });
  const at = blockById(editor.state.doc, id);
  if (at) open(editor, at.pos);
}

export const formulas: PageFeature = {
  extend: {
    inlineMath: (extension, page) =>
      extension.extend({ addNodeView: () => formulaView(page, false) }),
    blockMath: (extension, page) =>
      extension.extend({
        addNodeView: () => formulaView(page, true),
        // FormulaKeys has the one that opens the field.
        addInputRules: () => [],
      }),
  },
  extensions: (page) => (page.readOnly ? [] : [FormulaKeys]),
  Overlay: FormulaForm,
  slash: [
    {
      key: "formula",
      label: "Formula",
      detail: "On a line of its own",
      icon: "sigma",
      group: "Advanced",
      aliases: ["math", "equation", "latex", "katex", "$$$"],
      typed: "$$$",
      run: (editor) => void later(() => putBlockFormula(editor)),
    },
    {
      key: "inline-formula",
      label: "Formula in the text",
      detail: "As part of a sentence",
      icon: "sigma",
      group: "In the text",
      aliases: ["math", "equation", "latex", "$$"],
      typed: "$$",
      run: (editor) => void editor.commands.putFormula(),
    },
  ],
};
