import { type CSSProperties, useContext } from "react";
import { BlockShape, type BlockMark } from "./BlockShape";
import { noteOf } from "./blockLooks";
import { inkOf, Marked, Within, wash } from "./marks";
import type { ChangedBlock } from "./pageDiff";
import { useWriterName } from "./writers";

/** Rows, cells and list items can only hold their mark in themselves. */
const INNER = new Set([
  "tableRow",
  "tableCell",
  "tableHeader",
  "listItem",
  "taskItem",
  "column",
]);

/** The blocks of a page with what changed in them. */
export function ChangedBlocks({ blocks }: { blocks: ChangedBlock[] }) {
  const marked = useContext(Marked);
  return blocks
    .filter((b) => marked || b.change !== "removed")
    .map((block, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: a comparison never changes
      <Changed key={i} block={block} />
    ));
}

function Changed({ block }: { block: ChangedBlock }) {
  const marked = useContext(Marked);
  // Everything in a new list is new. One mark around it says so.
  const said = useContext(Within) === block.change;
  const nameOf = useWriterName();
  const { change, author } = block;
  const note = marked ? noteOf(block) : null;
  const whole = !said && (change === "added" || change === "removed");
  const inside = (
    <Within value={change}>
      <ChangedBlocks blocks={block.blocks} />
    </Within>
  );
  if (!marked || (!whole && !note))
    return <BlockShape block={block}>{inside}</BlockShape>;

  const by = author ? ` by ${nameOf(author)}` : "";
  const mark: BlockMark = {
    "data-change": block.starts || undefined,
    title: whole
      ? `${change === "added" ? "Added" : "Deleted"}${by}`
      : undefined,
    style: {
      background: whole ? wash(author, 7) : undefined,
      boxShadow: `inset 2px 0 0 ${inkOf(author)}`,
    } satisfies CSSProperties,
  };
  const label = note && (
    <span
      className="block text-xs font-medium select-none"
      style={{ color: "var(--b-pitch-600)" }}
    >
      {note + by}
    </span>
  );
  if (INNER.has(block.type))
    return (
      <BlockShape block={block} mark={mark} label={label}>
        {inside}
      </BlockShape>
    );
  return (
    <div
      {...mark}
      className="pl-3 pr-1 py-0.5 max-sm:-ml-2 -ml-3 rounded-r-(--b-radius-control)"
    >
      {label}
      <BlockShape block={block}>{inside}</BlockShape>
    </div>
  );
}
