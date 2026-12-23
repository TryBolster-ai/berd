import type { Decoration } from "@tiptap/pm/view";
import { createHighlightPlugin } from "prosemirror-highlight";
import { createParser, type Parser } from "prosemirror-highlight/shiki";
import type { HighlighterCore } from "shiki/core";

/* Colors for code. The highlighter and each language load when a page first needs them,
   and until then the code is there without colors. */

/** Longer code stays without colors, because all of it is read again at each key. */
const LONGEST = 20_000;
const THEMES = {
  light: "github-light-default",
  dark: "github-dark-default",
} as const;

let shiki: HighlighterCore | null = null;
let parse: Parser | null = null;
let starting: Promise<void> | null = null;
/** Whether a language has colors. One that is not here was not loaded yet. */
const hasColors = new Map<string, boolean>([
  ["", false],
  ["text", false],
  ["plaintext", false],
]);
/** Without a connection it is not tried again and again. */
let failures = 0;
const MOST_FAILURES = 3;
const loading = new Map<string, Promise<void>>();

const start = () => {
  starting ??= Promise.all([
    import("shiki/core"),
    import("shiki/engine/javascript"),
    import("shiki/themes"),
  ])
    .then(
      async ([core, { createJavaScriptRegexEngine }, { bundledThemes }]) => {
        shiki = await core.createHighlighterCore({
          langs: [],
          themes: [bundledThemes[THEMES.light], bundledThemes[THEMES.dark]],
          // Without this a single pattern it cannot read would leave all code plain.
          engine: createJavaScriptRegexEngine({ forgiving: true }),
        });
        // Both colors are in the page, so changing to dark needs no new work.
        parse = createParser(shiki, { themes: THEMES, defaultColor: false });
      },
    )
    .catch(() => {
      starting = null;
      failures += 1;
    });
  return starting;
};

const load = (language: string): Promise<void> => {
  let promise = loading.get(language);
  if (!promise) {
    promise = import("shiki/langs")
      .then(async ({ bundledLanguages }) => {
        const found =
          bundledLanguages[language as keyof typeof bundledLanguages];
        if (found) await shiki?.loadLanguage(found);
        return Boolean(found);
      })
      // Offline, or a language no one knows. The code can be read without colors.
      .catch(() => false)
      .then((found) => {
        hasColors.set(language, found);
      });
    loading.set(language, promise);
  }
  return promise;
};

/* Called again for the same code when a promise is done, and for each change of it. */
const parser: Parser = (options): Decoration[] | Promise<void> => {
  const language = options.language?.toLowerCase() ?? "";
  if (hasColors.get(language) === false) return [];
  if (options.content.length > LONGEST || failures >= MOST_FAILURES) return [];
  if (!parse) return start();
  return hasColors.has(language)
    ? parse({ ...options, language })
    : load(language);
};

export const highlightPlugin = () => createHighlightPlugin({ parser });
