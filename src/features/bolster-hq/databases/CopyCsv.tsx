import { useEffect, useState } from "react";
import { writeCsv } from "../files/database/model";
import { tellProblem } from "../files/drive/tell";
import { copyToClipboard } from "../platform/bridge";
import { Btn } from "../ui";

/** A cell as the database has it. An empty one is NULL, as in other database tools. */
const cellOf = (value: unknown) =>
  value === null || value === undefined
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

/**
 * Copies a table as CSV, with the names of its columns in the first row. It takes every
 * row that HQ got, also those below the last one that shows.
 *
 * Cells that begin like a formula stay as they are, other than in a CSV that Files saves:
 * this often goes back into a database.
 */
export function CopyCsv({
  columns,
  rows,
}: {
  columns: readonly string[];
  rows: readonly Record<string, unknown>[];
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const text = writeCsv([
      [...columns],
      ...rows.map((row) => columns.map((column) => cellOf(row[column]))),
    ]);
    if (await copyToClipboard(text)) setCopied(true);
    else tellProblem(new Error("Your computer did not let HQ copy this"));
  };

  return (
    <Btn
      severity="tertiary-borderless"
      size="xs"
      icon={copied ? "check" : "copy"}
      title="Copy as CSV, with the names of the columns"
      onClick={() => void copy()}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy CSV"}</span>
    </Btn>
  );
}
