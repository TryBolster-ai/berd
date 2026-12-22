/* The emoji list is large, so it loads the first time someone needs it. */
export interface Emoji {
  char: string;
  /** Its short name, as typed between colons. */
  name: string;
  words: string;
  group: number;
}

export const EMOJI_GROUPS: [group: number, label: string][] = [
  [0, "Smileys"],
  [1, "People"],
  [3, "Animals & nature"],
  [4, "Food & drink"],
  [5, "Travel & places"],
  [6, "Activities"],
  [7, "Objects"],
  [8, "Symbols"],
  [9, "Flags"],
];

const RECENT_KEY = "bolster-hq:recent-emoji";
const COMMON = ["👍", "✅", "👀", "🎉", "❤️", "😂", "🙏", "🔥"];

let list: Emoji[] = [];
let loading: Promise<Emoji[]> | null = null;

export function loadEmoji(): Promise<Emoji[]> {
  loading ??= Promise.all([
    import("emojibase-data/en/compact.json"),
    import("emojibase-data/en/shortcodes/github.json"),
  ])
    .then(([data, codes]) => {
      const names = codes.default as Record<string, string | string[]>;
      const items = data.default as {
        hexcode: string;
        label: string;
        unicode: string;
        tags?: string[];
        group?: number;
        order?: number;
      }[];
      list = items
        // Group 2 holds skin tones and hair, which mean nothing alone.
        .filter((e) => e.group !== undefined && e.group !== 2)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((e) => {
          const codesFor = [names[e.hexcode] ?? []].flat();
          return {
            char: e.unicode,
            name: codesFor[0] ?? e.label.toLowerCase().replace(/\W+/g, "_"),
            words: [e.label, ...codesFor, ...(e.tags ?? [])]
              .join(" ")
              .toLowerCase(),
            group: e.group ?? 0,
          };
        });
      return list;
    })
    .catch((err) => {
      loading = null; // A failed download may work next time.
      throw err;
    });
  return loading;
}

/** Best matches first: the short name, then any word that describes it. */
export function searchEmoji(emoji: Emoji[], query: string): Emoji[] {
  const q = query.toLowerCase().replace(/^:|:$/g, "").trim();
  if (!q) return emoji;
  const rank = (e: Emoji) => {
    if (e.name === q) return 0;
    if (e.name.startsWith(q)) return 1;
    if (e.name.includes(q)) return 2;
    return ` ${e.words}`.includes(` ${q}`) ? 3 : 4;
  };
  return emoji
    .map((e) => [rank(e), e] as const)
    .filter(([r]) => r < 4)
    .sort(([a], [b]) => a - b)
    .map(([, e]) => e);
}

/** Null until the list has loaded, which typing a colon starts. */
export const emojiNamed = (name: string) =>
  list.find((e) => e.name === name.toLowerCase())?.char ?? null;

export function recentEmoji(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return [...new Set([...saved, ...COMMON])].slice(0, 16);
  } catch {
    return COMMON;
  }
}

export function rememberEmoji(char: string) {
  try {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([...new Set([char, ...recentEmoji()])].slice(0, 16)),
    );
  } catch {
    // Without storage the common ones are shown.
  }
}

const EMOJI_ONLY =
  /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|\u200D|\uFE0F|\s)+$/u;

/** A message of just a few emoji is shown large. */
export const isEmojiOnly = (text: string) =>
  text.length < 60 && text.trim() !== "" && EMOJI_ONLY.test(text);
