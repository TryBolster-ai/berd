import { useCallback } from "react";
import { drawFormula } from "../../editors/page/features/media/formula/draw";

/** A formula to read. Its source shows until it is drawn, and stays when the part
    that draws formulas could not be loaded. */
export function Formula({
  latex,
  isBlock = false,
}: {
  latex: string;
  isBlock?: boolean;
}) {
  const draw = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      el.textContent = latex || "Empty formula";
      if (latex) drawFormula(el, latex, isBlock).catch(() => {});
    },
    [latex, isBlock],
  );
  return (
    <span
      ref={draw}
      role="img"
      aria-label={latex || "Empty formula"}
      className={
        isBlock
          ? "block py-2.5 text-center overflow-x-auto [&_.katex-display]:m-0"
          : ""
      }
    />
  );
}
