import type { Editor } from "@tiptap/core";
import type { FaIconName } from "../../../../../../components/FaIcon";
import type { SlashItem } from "../../types";
import { BACK_TINTS, TEXT_TINTS } from "../model/tints";
import { type Kind, KINDS } from "../model/kinds";
import { INTO_PAGE } from "../intoPage";

/* What the "/" menu lists: the things that every part of the page editor can add, and,
   once someone types, also what can be done with the block they are in. */

export interface SlashLine {
  key: string;
  label: string;
  detail?: string;
  icon: FaIconName;
  /** A color to show instead of the icon, or null for none. */
  tint?: string | null;
  section: string;
  aliases: string[];
  typed?: string;
  run: SlashItem["run"];
}

const SECTIONS: SlashItem["group"][] = [
  "Basic",
  "In the text",
  "Media",
  "Database",
  "Advanced",
  "Agent",
];

const turnLine = (
  {
    key,
    label,
    icon,
    aliases,
  }: Pick<Kind, "label" | "icon" | "aliases"> & {
    key: string;
  },
  run: SlashItem["run"],
): SlashLine => ({
  key: `turn:${key}`,
  label: `Turn into ${label.toLowerCase()}`,
  icon,
  section: "Turn into",
  // "turn heading" is what people type, without the "into".
  aliases: [label, ...aliases].map((name) => `turn ${name}`),
  run,
});
const turnLines: SlashLine[] = [
  ...KINDS.map((kind) =>
    turnLine(kind, (editor) => editor.commands.turnInto(kind.key)),
  ),
  turnLine(INTO_PAGE, INTO_PAGE.run),
];
const tintLines: SlashLine[] = [...TEXT_TINTS, ...BACK_TINTS].map(
  ({ color, label }) => ({
    key: `tint:${color}`,
    label: color ? label : "Default color",
    icon: "palette",
    tint: color,
    section: "Color",
    aliases: color ? ["color", label.replace(" ", "")] : ["color", "none"],
    run: (editor) => editor.commands.tintBlocks(color),
  }),
);
const action = (
  key: string,
  label: string,
  icon: FaIconName,
  run: (editor: Editor) => void,
  aliases: string[] = [],
): SlashLine => ({
  key,
  label,
  icon,
  section: "Actions",
  aliases,
  run,
});
const ACTIONS: SlashLine[] = [
  action(
    "duplicate",
    "Duplicate",
    "copy",
    (e) => e.commands.duplicateBlocks(),
    ["copy", "clone"],
  ),
  action("moveUp", "Move up", "arrowUp", (e) => e.commands.moveBlocks(-1)),
  action("moveDown", "Move down", "arrowDown", (e) => e.commands.moveBlocks(1)),
  action("link", "Copy link to block", "link", (e) =>
    e.commands.copyBlockLink(),
  ),
  action("delete", "Delete", "trash", (e) => e.commands.deleteBlocks(), [
    "remove",
  ]),
];

const plain = (text: string) => text.toLowerCase().replace(/\s+/g, "");

/** How well something fits what was typed. Lower is better, null does not fit. */
export function rankOf(
  { label, aliases }: Pick<SlashLine, "label" | "aliases">,
  query: string,
): number | null {
  const q = plain(query);
  const names = [label, ...aliases].map(plain);
  // What it is called comes before what else it answers to: "/calendar" is the calendar
  // and not a date.
  if (names[0] === q) return -1;
  if (names.includes(q)) return 0;
  if (names[0].startsWith(q)) return 1;
  const words = label.toLowerCase().split(/\s+/);
  if (words.some((w) => w.startsWith(q))) return 2;
  if (names.some((n) => n.startsWith(q))) return 2;
  return names.some((n) => q.length > 1 && n.includes(q)) ? 3 : null;
}

/**
 * The lines for what was typed after the "/".
 *
 * @param items what can be added, of all features
 * @param recent keys of what this person used last, which come first
 * @param onlyText in a table cell, which can hold no blocks
 */
export function slashLines(
  items: SlashItem[],
  query: string,
  {
    recent = [],
    onlyText = false,
  }: { recent?: string[]; onlyText?: boolean } = {},
): SlashLine[] {
  const all: SlashLine[] = SECTIONS.flatMap((group) =>
    onlyText && group !== "In the text"
      ? []
      : items
          .filter((item) => item.group === group)
          .map(({ group: section, ...item }) => ({ ...item, section })),
  );
  if (!query.trim()) {
    const used = recent.flatMap((key) => all.find((l) => l.key === key) ?? []);
    return [
      ...used.map((l) => ({
        ...l,
        key: `used:${l.key}`,
        section: "Last used",
      })),
      ...all,
    ];
  }
  const more = onlyText ? [] : [...turnLines, ...tintLines, ...ACTIONS];
  return [...all, ...more]
    .flatMap((line) => {
      const rank = rankOf(line, query);
      return rank === null ? [] : [{ line, rank }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ line }) => line);
}

/* What was used last, so that the few things someone always adds are right there. */
const RECENT_KEY = "bolster-hq:recent-blocks";
const MOST_RECENT = 3;
export function recentKeys(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.map(String).slice(0, MOST_RECENT) : [];
  } catch {
    return [];
  }
}
export function rememberKey(key: string) {
  const name = key.replace(/^used:/, "");
  if (/^(turn|tint):/.test(name) || ACTIONS.some((a) => a.key === name)) return;
  try {
    const next = [name, ...recentKeys().filter((k) => k !== name)];
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify(next.slice(0, MOST_RECENT)),
    );
  } catch {
    // Without storage they start with the first line.
  }
}
