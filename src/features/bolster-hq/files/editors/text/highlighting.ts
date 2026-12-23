import type { HighlighterCore } from "shiki/core";
import type { StateStack } from "shiki/textmate";

/* Colours for code, worked out line by line. Only what is on screen and the lines
   before it are done, and after an edit only the lines it can have changed, so that
   typing stays quick in long files. */

export interface Piece {
  text: string;
  color?: string;
}

interface Line {
  text: string;
  before: StateStack;
  after: StateStack;
  pieces: Piece[];
}

export interface Highlighter {
  /** The lines as they are now. */
  update: (lines: string[]) => void;
  /** Works for at most `ms`. True when the lines up to `until` have their colours. */
  advance: (until: number, ms: number) => boolean;
  /** Null for a line that has no colours yet. */
  pieces: (line: number) => Piece[] | null;
}

/** Code that was made smaller by a program has lines no one reads, and one of them
    can take seconds. */
const LONGEST_LINE = 3_000;
const LINE_MS = 50;
/** The first lines also wait for the rules of the language to be read, which takes
    longer than a line may on a slow computer. Each try gets further. */
const MOST_TRIES = 6;

type Grammar = ReturnType<HighlighterCore["getLanguage"]>;
type Textmate = typeof import("shiki/textmate");

export function createHighlighter(
  grammar: Grammar,
  colors: string[],
  { EncodedTokenMetadata, INITIAL }: Textmate,
): Highlighter {
  let lines: string[] = [];
  /** What is known of each line. May be of an earlier text, which is checked. */
  let known: (Line | undefined)[] = [];
  /** How many lines from the start are right. */
  let right = 0;
  /** How often the next line ran out of time. */
  let tries = 0;

  /** Null when it ran out of time and is worth another try. */
  const work = (text: string, before: StateStack): Line | null => {
    if (text.length > LONGEST_LINE)
      return { text, before, after: before, pieces: [{ text }] };
    const { tokens, ruleStack, stoppedEarly } = grammar.tokenizeLine2(
      text,
      before,
      LINE_MS,
    );
    tries = stoppedEarly ? tries + 1 : 0;
    if (stoppedEarly && tries < MOST_TRIES) return null;
    tries = 0;
    const pieces: Piece[] = [];
    for (let i = 0; i < tokens.length; i += 2) {
      const color = colors[EncodedTokenMetadata.getForeground(tokens[i + 1])];
      const words = text.slice(tokens[i], tokens[i + 2] ?? text.length);
      const last = pieces.at(-1);
      if (last?.color === color) last.text += words;
      else if (words) pieces.push({ text: words, color });
    }
    // Where it stopped is in the middle of something, and would colour every line
    // below it wrongly.
    return { text, before, after: stoppedEarly ? before : ruleStack, pieces };
  };

  return {
    update(next) {
      const shortest = Math.min(lines.length, next.length);
      let start = 0;
      while (start < shortest && lines[start] === next[start]) start += 1;
      let end = 0;
      while (
        end < shortest - start &&
        lines[lines.length - 1 - end] === next[next.length - 1 - end]
      )
        end += 1;
      // The lines after the edit move along with what is known of them.
      known = [
        ...known.slice(0, start),
        ...new Array<undefined>(next.length - start - end),
        ...Array.from({ length: end }, (_, i) => known[lines.length - end + i]),
      ];
      lines = next;
      tries = 0;
      right = Math.min(right, start);
    },

    advance(until, ms) {
      const stop = performance.now() + ms;
      const last = Math.min(until, lines.length);
      while (right < last) {
        const before = known[right - 1]?.after ?? INITIAL;
        const line = known[right];
        if (line?.text !== lines[right] || !line.before.equals(before)) {
          if (performance.now() > stop) return false;
          const worked = work(lines[right], before);
          if (!worked) continue;
          known[right] = worked;
        }
        right += 1;
      }
      return true;
    },

    // Colours of an earlier moment are better than none for the time it takes.
    pieces: (i) =>
      known[i]?.text === lines[i] ? (known[i]?.pieces ?? null) : null,
  };
}

/** What Shiki calls them, where it does not know the file extension. */
const LANGUAGES: Record<string, string> = {
  htm: "html",
  h: "c",
  env: "dotenv",
  txt: "",
};

/** The highlighter for a kind of file, or null for plain text. Only that language is
    downloaded. */
export async function loadHighlighter(
  ext: string,
  dark: boolean,
): Promise<Highlighter | null> {
  const name = LANGUAGES[ext] ?? ext;
  if (!name) return null;
  const { bundledLanguages } = await import("shiki/langs");
  const language = bundledLanguages[name as keyof typeof bundledLanguages];
  if (!language) return null;
  const [core, { createJavaScriptRegexEngine }, themes, textmate] =
    await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
      import("shiki/themes"),
      import("shiki/textmate"),
    ]);
  const theme = dark ? "github-dark-default" : "github-light-default";
  const shiki = await core.createHighlighterCore({
    langs: [language],
    themes: [themes.bundledThemes[theme]],
    // Without this a single pattern it cannot read would leave all code plain.
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  const { colorMap } = shiki.setTheme(theme);
  return createHighlighter(shiki.getLanguage(name), colorMap, textmate);
}
