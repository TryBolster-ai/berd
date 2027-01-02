import { CopyCsv } from "./CopyCsv";
import { countOf, numberOf } from "./scripts/words";
import type { DbResult } from "./types";

/** With more rows than this the page gets slow, and nobody reads that far. */
const SHOWN = 500;

const textOf = (value: unknown) =>
  value === null || value === undefined
    ? "NULL"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

/** A table that a database answered with, and a button that copies it as CSV. */
export function ResultTable({
  result: { columns, rows, rowCount },
  title,
}: {
  result: DbResult;
  title: string;
}) {
  const shown = rows.slice(0, SHOWN);
  return (
    <>
      <div
        className="shrink-0 h-10 pl-3 pr-1.5 flex items-center gap-2 text-xs tabular-nums"
        style={{
          borderBottom: "1px solid var(--b-line-card)",
          color: "var(--b-pitch-600)",
        }}
      >
        <span
          className="font-medium truncate"
          style={{ color: "var(--b-pitch)" }}
        >
          {title}
        </span>
        <span className="shrink-0">{countOf(rowCount, "row")}</span>
        {shown.length < rowCount && (
          <span className="truncate">
            The first {numberOf(shown.length)} show
            {rows.length < rowCount
              ? `, and ${numberOf(rows.length)} can be copied`
              : ""}
          </span>
        )}
        <span className="ml-auto shrink-0">
          <CopyCsv columns={columns} rows={rows} />
        </span>
      </div>
      <div className="flex-1 min-h-0 overflow-auto b-scroll">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column}
                  className="sticky top-0 text-left font-medium px-3 py-2 whitespace-nowrap"
                  style={{
                    background: "var(--b-cement-100)",
                    color: "var(--b-pitch-600)",
                  }}
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr
                // biome-ignore lint/suspicious/noArrayIndexKey: query result rows have no stable key
                key={i}
                className="b-hover-btn"
                style={{ borderBottom: "1px solid var(--b-line-card)" }}
              >
                {columns.map((column) => {
                  const text = textOf(row[column]);
                  const isNull = (row[column] ?? null) === null;
                  return (
                    <td
                      key={column}
                      className="px-3 py-2 max-w-xs truncate tabular-nums"
                      style={{
                        color: isNull ? "var(--b-pitch-400)" : "var(--b-pitch)",
                      }}
                      title={text}
                    >
                      {text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
