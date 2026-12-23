import type { Editor } from "@tiptap/core";
import type { FaIconName } from "../../../../../../components/FaIcon";
import type { MenuEntry } from "../../../../../ui/Menu";
import type { OpenPage, PageFeature } from "../../types";
import { INTO_PAGE } from "../intoPage";
import { canTurn } from "../model/convert";
import { KINDS, kindOf } from "../model/kinds";
import { BACK_TINTS, TEXT_TINTS, tintOf } from "../model/tints";
import type { Unit } from "../model/units";
import { rankOf } from "../slash/lines";

/* What can be done with the selected blocks, as lines of their menu. */

export interface MenuLine {
  key: string;
  label: string;
  icon?: FaIconName;
  /** A color to show instead of the icon, or null for none. */
  tint?: string | null;
  keys?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  /** Starts a new group. */
  ruled?: boolean;
  aliases?: string[];
  items?: MenuLine[];
  run?: () => void;
}

const turnLines = (
  editor: Editor,
  page: OpenPage,
  units: Unit[],
): MenuLine[] => {
  const [{ node, pos }] = units;
  const now =
    units.length === 1
      ? kindOf(node, editor.state.doc.resolve(pos).parent)
      : null;
  return [
    ...KINDS.map(({ key, label, icon, aliases }) => ({
      key,
      label,
      icon,
      aliases,
      checked: key === now,
      run: () => editor.commands.turnInto(key),
    })),
    { ...INTO_PAGE, ruled: true, run: () => INTO_PAGE.run(editor, page) },
  ];
};

const tintLines = (editor: Editor, units: Unit[]): MenuLine[] => {
  const now = units.length === 1 ? tintOf(units[0].node) : undefined;
  const line =
    (ruledAt: number) =>
    ({ color, label }: { color: string | null; label: string }, i: number) => ({
      key: `tint:${color}`,
      label,
      tint: color,
      checked: color === now,
      ruled: i === ruledAt,
      aliases: ["color"],
      run: () => editor.commands.tintBlocks(color),
    });
  return [...TEXT_TINTS.map(line(-1)), ...BACK_TINTS.map(line(0))];
};

/** Lines another part of the editor brings are made for any menu in HQ. */
function fromEntries(entries: MenuEntry[], before = "more"): MenuLine[] {
  const lines: MenuLine[] = [];
  let ruled = true;
  for (const entry of entries) {
    if (entry === "line") {
      ruled = true;
      continue;
    }
    const { onSelect, items, ...rest } = entry;
    const key = `${before}:${entry.label}`;
    lines.push({
      ...rest,
      key,
      ruled: ruled && lines.length > 0,
      items: items && fromEntries(items, key),
      run: onSelect,
    });
    ruled = false;
  }
  return lines;
}

export function menuLines(
  editor: Editor,
  page: OpenPage,
  units: Unit[],
  features: PageFeature[],
): MenuLine[] {
  const { commands } = editor;
  const isOne = units.length === 1;
  // What is only for one block, such as the caption of a picture.
  const more = isOne
    ? features.flatMap(
        (f) => f.blockMenu?.({ editor, page, ...units[0] }) ?? [],
      )
    : [];
  return [
    ...(units.some(canTurn)
      ? [
          {
            key: "turn",
            label: "Turn into",
            icon: "refresh" as const,
            items: turnLines(editor, page, units),
          },
        ]
      : []),
    {
      key: "color",
      label: "Color",
      icon: "palette",
      items: tintLines(editor, units),
    },
    ...fromEntries(more).map((line, i) =>
      i ? line : { ...line, ruled: true },
    ),
    {
      key: "link",
      label: "Copy link to block",
      icon: "link",
      ruled: true,
      run: () => commands.copyBlockLink(),
    },
    {
      key: "duplicate",
      label: "Duplicate",
      icon: "copy",
      keys: "Mod+D",
      aliases: ["copy"],
      run: () => commands.duplicateBlocks(),
    },
    {
      key: "up",
      label: "Move up",
      icon: "arrowUp",
      keys: "Mod+Shift+↑",
      run: () => commands.moveBlocks(-1),
    },
    {
      key: "down",
      label: "Move down",
      icon: "arrowDown",
      keys: "Mod+Shift+↓",
      run: () => commands.moveBlocks(1),
    },
    {
      key: "delete",
      label: "Delete",
      icon: "trash",
      keys: "Delete",
      danger: true,
      ruled: true,
      aliases: ["remove"],
      run: () => commands.deleteBlocks(),
    },
  ];
}

/** Every line that fits what was typed, also the ones inside another line. */
export function searchLines(lines: MenuLine[], query: string): MenuLine[] {
  const all = lines.flatMap((line) =>
    line.items
      ? line.items.map((item) => ({
          ...item,
          label: `${line.label} ${item.label.toLowerCase()}`,
          aliases: [item.label, ...(item.aliases ?? [])],
          ruled: false,
        }))
      : [{ ...line, ruled: false }],
  );
  return all
    .flatMap((line) => {
      const rank = rankOf({ aliases: [], ...line }, query);
      return rank === null || line.disabled ? [] : [{ line, rank }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ line }) => line);
}
