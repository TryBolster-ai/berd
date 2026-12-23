import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import type { HqFile } from "../../types";
import { type Column, type Result, resultText, type World } from "../model";
import { Linked, Person, Tick } from "./looks";

/** Whatever a formula or a rollup came to. */
export function ResultLook({
  row,
  column,
  world,
  wrap,
}: {
  row: HqFile;
  column: Column;
  world: World<HqFile>;
  wrap: boolean;
}) {
  const value = world.value(row, column) as Result;
  if (value === null) return null;
  if (typeof value === "boolean") return <Tick on={value} />;
  if (typeof value === "object" && "problem" in value)
    return (
      <span
        className="inline-flex min-w-0 items-center gap-1.5"
        style={{ color: "var(--b-danger-ink)" }}
        title={value.problem}
      >
        <FaIcon name="warning" className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{value.problem}</span>
      </span>
    );
  if (typeof value === "number")
    return <span className="b-db-number">{world.text(row, column)}</span>;
  if (Array.isArray(value))
    return (
      <span className={cn("b-db-several", wrap && "flex-wrap")}>
        {value.map((v, i) => (
          <Listed
            // biome-ignore lint/suspicious/noArrayIndexKey: worked out anew each time
            key={i}
            value={v}
            format={world.formatOf(row.parentId ?? "", column)}
            names={world.names}
          />
        ))}
      </span>
    );
  return (
    <span className={cn("b-db-words", wrap && "is-wrapped")}>
      {world.text(row, column)}
    </span>
  );
}

function Listed({
  value,
  format,
  names,
}: {
  value: Result;
  format: Partial<Column>;
  names: World["names"];
}) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    if ("person" in value) return <Person id={value.person} names={names} />;
    if ("row" in value) return <Linked id={value.row} names={names} />;
  }
  return (
    <span className="b-db-linked">
      <span className="truncate">{resultText(value, names, format)}</span>
    </span>
  );
}
