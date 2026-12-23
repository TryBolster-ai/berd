import type { HqFile } from "../../../types";
import { useViewHere } from "../../ViewContext";
import { TotalCell } from "../Totals";
import { isCell, isRow } from "./roles";
import { cellWidth } from "./widths";
import "./lines.css";

/** What the columns of some rows add up to, each under its column. */
export function TotalsLine({
  rows,
  foot = false,
}: {
  rows: HqFile[];
  /** Under the whole table, where it stays in sight. */
  foot?: boolean;
}) {
  const { columns } = useViewHere();
  return (
    <div {...isRow()} className={foot ? "b-db-totals is-foot" : "b-db-totals"}>
      <div className="b-db-gutter" />
      {columns.map((c) => (
        <div
          key={c.id}
          {...isCell()}
          className={
            c.type === "title" ? "b-db-total-cell is-title" : "b-db-total-cell"
          }
          style={cellWidth(c.id)}
        >
          <TotalCell column={c} rows={rows} />
        </div>
      ))}
    </div>
  );
}
