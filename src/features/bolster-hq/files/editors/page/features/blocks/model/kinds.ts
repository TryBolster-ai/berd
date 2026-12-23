import type { Node } from "@tiptap/pm/model";
import type { FaIconName } from "../../../../../../components/FaIcon";

/* The kinds of block that text can be in. One list for the "/" menu, for "Turn into",
   for the keys and for what an empty block says, so that they never differ. */

export type KindKey =
  | "text"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "bullet"
  | "number"
  | "todo"
  | "toggle"
  | "toggle1"
  | "toggle2"
  | "toggle3"
  | "quote"
  | "callout"
  | "code";

export interface Kind {
  key: KindKey;
  label: string;
  detail: string;
  icon: FaIconName;
  aliases: string[];
  /** What to type at the start of a line for it. */
  typed?: string;
  /** With Mod+Alt or Mod+Shift, as in Notion. */
  digit?: number;
  /** What an empty one says. */
  hint: string;
}

const heading = (level: 1 | 2 | 3 | 4, detail: string): Kind => ({
  key: `heading${level}`,
  label: `Heading ${level}`,
  detail,
  icon: "heading",
  aliases: [`h${level}`, "#".repeat(level), "title"],
  typed: "#".repeat(level),
  // Four is the to-do list.
  digit: level < 4 ? level : undefined,
  hint: `Heading ${level}`,
});
const toggleHeading = (level: 1 | 2 | 3): Kind => ({
  key: `toggle${level}`,
  label: `Toggle heading ${level}`,
  detail: "A heading that hides what is under it",
  icon: "caretRight",
  aliases: [`th${level}`, `toggleh${level}`, "collapse", "fold"],
  hint: `Heading ${level}`,
});

export const KINDS: Kind[] = [
  {
    key: "text",
    label: "Text",
    detail: "Plain writing",
    icon: "textFormat",
    aliases: ["plain", "paragraph", "p"],
    digit: 0,
    hint: "",
  },
  heading(1, "A large title"),
  heading(2, "A title in between"),
  heading(3, "A small title"),
  heading(4, "The smallest title"),
  {
    key: "bullet",
    label: "Bulleted list",
    detail: "A simple list",
    icon: "listBullet",
    aliases: ["ul", "unordered", "point", "-"],
    typed: "-",
    digit: 5,
    hint: "List",
  },
  {
    key: "number",
    label: "Numbered list",
    detail: "A list that counts",
    icon: "listOrdered",
    aliases: ["ol", "ordered", "num", "1."],
    typed: "1.",
    digit: 6,
    hint: "List",
  },
  {
    key: "todo",
    label: "To-do list",
    detail: "Things to tick off",
    icon: "listCheck",
    aliases: ["todo", "task", "checkbox", "check", "[]"],
    typed: "[]",
    digit: 4,
    hint: "To-do",
  },
  {
    key: "toggle",
    label: "Toggle list",
    detail: "Hides what is under it",
    icon: "caretRight",
    aliases: ["collapse", "fold", "details", ">"],
    typed: ">",
    digit: 7,
    hint: "Toggle",
  },
  {
    key: "code",
    label: "Code",
    detail: "Code in its own colors",
    icon: "code",
    aliases: ["codeblock", "snippet", "pre", "```"],
    typed: "```",
    digit: 8,
    hint: "",
  },
  {
    key: "quote",
    label: "Quote",
    detail: "Someone's own words",
    icon: "quote",
    aliases: ["blockquote", "citation", '"'],
    typed: '"',
    hint: "Empty quote",
  },
  {
    key: "callout",
    label: "Callout",
    detail: "Makes something stand out",
    icon: "info",
    aliases: ["note", "info", "tip", "warning", "box"],
    hint: "Write something",
  },
  toggleHeading(1),
  toggleHeading(2),
  toggleHeading(3),
];

const byKey = new Map(KINDS.map((k) => [k.key, k]));
export const kindNamed = (key: string): Kind | undefined =>
  byKey.get(key as KindKey);

/** What kind a block is, or null for one that is not text, such as a picture. */
export function kindOf(node: Node, parent?: Node | null): KindKey | null {
  switch (node.type.name) {
    case "paragraph":
      return "text";
    case "heading":
      return `heading${Math.min(Number(node.attrs.level) || 1, 4) as 1 | 2 | 3 | 4}`;
    case "listItem":
      return parent?.type.name === "orderedList" ? "number" : "bullet";
    case "taskItem":
      return "todo";
    case "details": {
      const level = Number(node.attrs.level);
      return level >= 1 && level <= 3
        ? `toggle${level as 1 | 2 | 3}`
        : "toggle";
    }
    case "blockquote":
      return "quote";
    case "callout":
      return "callout";
    case "codeBlock":
      return "code";
    default:
      return null;
  }
}
