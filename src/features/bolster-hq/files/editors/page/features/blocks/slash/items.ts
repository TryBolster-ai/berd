import type { SlashItem } from "../../types";
import { MOST_COLUMNS } from "../model/columns";
import { KINDS } from "../model/kinds";

const columns = (count: number): SlashItem => ({
  key: `columns${count}`,
  label: `${count} columns`,
  detail: "Blocks beside each other",
  icon: "panelRight",
  group: "Advanced",
  aliases: ["columns", `col${count}`, "beside", "layout"],
  run: (editor) => editor.commands.startColumns(count),
});

/** What this part of the editor adds to the "/" menu. */
export const BLOCK_ITEMS: SlashItem[] = [
  ...KINDS.map(
    ({ key, label, detail, icon, aliases, typed }): SlashItem => ({
      key,
      label,
      detail,
      icon,
      aliases,
      typed,
      group: "Basic",
      run: (editor) => editor.commands.startBlock(key),
    }),
  ),
  {
    key: "divider",
    label: "Divider",
    detail: "A line across the page",
    icon: "minus",
    group: "Basic",
    aliases: ["hr", "line", "rule", "separator", "---"],
    typed: "---",
    run: (editor) => editor.commands.startDivider(),
  },
  ...Array.from({ length: MOST_COLUMNS - 1 }, (_, i) => columns(i + 2)),
];
