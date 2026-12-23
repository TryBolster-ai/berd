import type { ReactNode } from "react";

/** The top left corner of a table. More than this is too small to read. */
export const MOST_COLUMNS = 3;
export const MOST_ROWS = 8;

/** @param head the names of the columns */
export function SmallTable({
  head,
  rows,
}: {
  head: string[];
  rows: { key: string; cells: ReactNode[] }[];
}) {
  const columns = {
    gridTemplateColumns: `1.4fr repeat(${head.length - 1}, 1fr)`,
  };
  return (
    <div className="b-look-table">
      <div className="is-head" style={columns}>
        {head.map((name, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two can have the same name
          <span key={i}>{name}</span>
        ))}
      </div>
      {rows.map(({ key, cells }) => (
        <div key={key} style={columns}>
          {cells.map((cell, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a cell is its place
            <span key={i}>{cell}</span>
          ))}
        </div>
      ))}
    </div>
  );
}
