import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { isComposing } from "@/features/bolster-hq/chat/composing";
import { Floating } from "../../inline/common/Floating";
import { mediaState, type OpenFormula } from "../state";
import { drawFormula, formulaProblem } from "./draw";

/** The field below a formula. What it will look like shows as they type. */
export function FormulaForm({ editor }: { editor: Editor }) {
  const formula = mediaState.use(editor, (s) => s.formula);
  return formula ? <Form editor={editor} formula={formula} /> : null;
}

function Form({ editor, formula }: { editor: Editor; formula: OpenFormula }) {
  const [latex, setLatex] = useState(formula.latex);
  const [problem, setProblem] = useState<string | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let isOld = false;
    if (preview.current)
      drawFormula(preview.current, latex, formula.isBlock).catch(() => {});
    void formulaProblem(latex).then(
      (next) => !isOld && setProblem(latex.trim() ? next : null),
      () => {},
    );
    return () => {
      isOld = true;
    };
  }, [latex, formula.isBlock]);

  useEffect(() => {
    const { current } = field;
    current?.setSelectionRange(current.value.length, current.value.length);
  }, []);

  const close = (after: boolean) => {
    mediaState.set(editor, { formula: null });
    formula.done(latex, after);
  };

  return (
    <Floating
      editor={editor}
      anchor={() =>
        formula.dom.isConnected ? formula.dom.getBoundingClientRect() : null
      }
      onClose={() => close(false)}
      label="Formula"
      className="b-formula-form"
      room={200}
    >
      <div ref={preview} className="b-formula-preview b-scroll" aria-hidden />
      <textarea
        ref={field}
        // biome-ignore lint/a11y/noAutofocus: opened to write in it
        autoFocus
        rows={formula.isBlock ? 3 : 1}
        className="b-input b-formula-field"
        aria-label="Formula in LaTeX"
        aria-invalid={problem !== null}
        placeholder="E = mc^2"
        spellCheck={false}
        value={latex}
        onChange={(e) => setLatex(e.target.value)}
        onKeyDown={(e) => {
          if (isComposing(e) || e.key !== "Enter" || e.shiftKey) return;
          e.preventDefault();
          close(true);
        }}
      />
      <div className="mt-1.5 flex items-center gap-2">
        <span
          role="status"
          className="min-w-0 flex-1 truncate text-xs"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {problem}
        </span>
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={() => close(true)}
        >
          Done
        </button>
      </div>
    </Floating>
  );
}
