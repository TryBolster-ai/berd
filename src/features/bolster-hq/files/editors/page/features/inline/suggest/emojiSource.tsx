import {
  type Emoji,
  emojiNamed,
  loadEmoji,
  recentEmoji,
  rememberEmoji,
  searchEmoji,
} from "@/features/bolster-hq/chat/emoji";
import { afterSpace, type Suggestion, type SuggestSource } from "./types";

const MOST = 9;

const put = (char: string): Suggestion["run"] => {
  return (editor, range) => {
    rememberEmoji(char);
    editor.chain().focus().insertContentAt(range, char).run();
  };
};

/** Typing ":smi" lists emoji and ":smile:" puts one in at once, as in HQ's chat. */
export const emojiSource: SuggestSource = {
  trigger: ":",
  label: "Emoji",
  after: afterSpace,
  // One letter after a colon is more often a list like "A: b" without its space.
  least: 2,
  async find(query) {
    let all: Emoji[];
    try {
      all = await loadEmoji();
    } catch {
      return [];
    }
    if (!/^[\w+-]+$/.test(query)) return [];
    const recent = recentEmoji();
    const rank = (e: Emoji) =>
      e.name === query ? -1 : recent.includes(e.char) ? 0 : 1;
    return searchEmoji(all, query)
      .slice(0, 40)
      .map((e, i) => ({ e, i }))
      .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
      .slice(0, MOST)
      .map(({ e }) => ({
        key: e.char,
        group: "Emoji",
        label: e.name.replace(/_/g, " "),
        icon: <span className="w-6 text-center text-lg">{e.char}</span>,
        run: put(e.char),
      }));
  },
  exact(query) {
    const name = /^([\w+-]{2,}):$/.exec(query)?.[1];
    const char = name && emojiNamed(name);
    return char
      ? {
          key: char,
          group: "Emoji",
          label: name,
          icon: null,
          run: put(char),
        }
      : null;
  },
};
