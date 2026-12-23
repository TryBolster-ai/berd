/* The languages code can be in. The full list comes with the highlighter, which is
   large, so it only loads when someone looks for a language. */

export interface Language {
  /** What the page keeps, which is also what stands behind the ``` in Markdown. */
  id: string;
  name: string;
  /** Other names for it, such as "js". */
  aliases: string[];
}

const common = (id: string, name: string, ...aliases: string[]): Language => ({
  id,
  name,
  aliases,
});

export const PLAIN = common("", "Plain text", "text", "none", "txt");
/** The ones people here use most, first in the list. */
export const COMMON: Language[] = [
  PLAIN,
  common("javascript", "JavaScript", "js", "mjs", "cjs"),
  common("typescript", "TypeScript", "ts", "mts", "cts"),
  common("tsx", "TSX"),
  common("jsx", "JSX"),
  common("json", "JSON"),
  common("html", "HTML"),
  common("css", "CSS"),
  common("python", "Python", "py"),
  common("bash", "Shell", "sh", "shell", "zsh", "shellscript"),
  common("sql", "SQL"),
  common("yaml", "YAML", "yml"),
  common("markdown", "Markdown", "md"),
];

const named = (id: string) => (l: Language) =>
  l.id === id || l.aliases.includes(id);

let all: Promise<Language[]> | null = null;
/** Every language, the common ones first. */
export function loadLanguages(): Promise<Language[]> {
  all ??= import("shiki/langs").then(
    ({ bundledLanguagesInfo }) => [
      ...COMMON,
      ...bundledLanguagesInfo
        .map(({ id, name, aliases = [] }) => ({ id, name, aliases }))
        .filter(({ id }) => !COMMON.some(named(id)))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ],
    () => {
      // Offline, for example. It may work next time.
      all = null;
      return COMMON;
    },
  );
  return all;
}

/** Best matches first. */
export function searchLanguages(list: Language[], query: string): Language[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const rank = ({ id, name, aliases }: Language) => {
    const names = [id, name.toLowerCase(), ...aliases];
    if (names.includes(q)) return 0;
    if (names.some((n) => n.startsWith(q))) return 1;
    return names.some((n) => n.includes(q)) ? 2 : 3;
  };
  return list
    .map((l) => [rank(l), l] as const)
    .filter(([r]) => r < 3)
    .sort(([a], [b]) => a - b)
    .map(([, l]) => l);
}

export const languageName = (id: string | null): string =>
  id ? (COMMON.find(named(id))?.name ?? id) : PLAIN.name;
