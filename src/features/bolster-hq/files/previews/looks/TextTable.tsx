import { useMemo } from "react";
import { readCsv } from "../../database/model";
import type { HqFile } from "../../types";
import { MOST_COLUMNS, MOST_ROWS, SmallTable } from "./SmallTable";

/** The start of a CSV. @param text its first lines, of which the last may be cut off */
export function TextTable({ file, text }: { file: HqFile; text: string }) {
  const [head = [], ...rows] = useMemo(() => {
    const isAll = text.length >= file.size;
    const end = isAll ? text.length : text.lastIndexOf("\n");
    // One line longer than all that was sent.
    const whole = end < 0 ? text : text.slice(0, end);
    return readCsv(whole, file.ext === "tsv" ? "\t" : undefined)
      .slice(0, MOST_ROWS + 1)
      .map((row) => row.slice(0, MOST_COLUMNS));
  }, [text, file.size, file.ext]);
  return (
    <SmallTable
      head={head}
      rows={rows.map((cells, i) => ({
        key: String(i),
        // Every line as wide as the first, also when it has fewer cells.
        cells: head.map((_, at) => cells[at] ?? ""),
      }))}
    />
  );
}
