type Katex = typeof import("katex").default;

let loaded: Katex | null = null;
let loading: Promise<Katex> | null = null;

/** The part that draws formulas and its letters load with the first formula. */
export function loadKatex(): Promise<Katex> {
  loading ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")])
    .then(([katex]) => {
      loaded = katex.default;
      return loaded;
    })
    .catch((err) => {
      loading = null; // It may work the next time.
      throw err;
    });
  return loading;
}

/**
 * Draws a formula in an element. One that is not finished or wrong is drawn as far as
 * it goes, with the wrong part in red, and never throws.
 */
export async function drawFormula(
  dom: HTMLElement,
  latex: string,
  isBlock: boolean,
) {
  const katex = loaded ?? (await loadKatex());
  katex.render(latex, dom, {
    displayMode: isBlock,
    throwOnError: false,
    errorColor: "var(--b-danger-ink)",
    // Formulas come from everyone who writes in the page: no links or styles in them.
    trust: false,
    maxExpand: 200,
    maxSize: 20,
  });
}

/** What is wrong with it, in a few words, or null. */
export async function formulaProblem(latex: string): Promise<string | null> {
  const katex = loaded ?? (await loadKatex());
  try {
    katex.renderToString(latex, { throwOnError: true, trust: false });
    return null;
  } catch (err) {
    return (err as Error).message
      .replace(/^KaTeX parse error: /, "")
      .replace(/ at position \d+:.*$/s, "")
      .replace(/ at end of input:.*$/s, "");
  }
}
