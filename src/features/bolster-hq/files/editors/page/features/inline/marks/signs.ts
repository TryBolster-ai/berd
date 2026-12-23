import { type AnyExtension, markInputRule, markPasteRule } from "@tiptap/core";

/** What can be typed around words for each mark. Two lines look the same with one,
    which is Notion's way, and with two. */
const SIGNS: Record<string, string[]> = {
  bold: ["**", "__"],
  italic: ["*", "_"],
  strike: ["~~", "~"],
  highlight: ["=="],
};

/** Words right between two signs, at the start or after a space. */
const between = (sign: string) => {
  const one = sign[0];
  const both = sign.replaceAll("*", "\\*");
  return `(?:^|\\s)(${both}(?![\\s${one}])([^${one}]*[^${one}\\s])${both})`;
};

/**
 * "**bold**" becomes bold, and "5 * 3 * 2" and "a == b == c" stay what they are.
 * TipTap's own rules also take what has spaces next to the signs, and pasting a sum
 * would lose them.
 */
export function withSigns(mark: AnyExtension): AnyExtension {
  const signs = SIGNS[mark.name];
  if (!signs) return mark;
  return mark.extend({
    addInputRules() {
      return signs.map((sign) =>
        markInputRule({
          find: new RegExp(`${between(sign)}$`),
          type: this.editor.schema.marks[mark.name],
        }),
      );
    },
    addPasteRules() {
      return signs.map((sign) =>
        markPasteRule({
          find: new RegExp(
            `${between(sign)}(?!${sign[0].replace("*", "\\*")})`,
            "g",
          ),
          type: this.editor.schema.marks[mark.name],
        }),
      );
    },
  });
}
