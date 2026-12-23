import { cn } from "@/shared/lib/cn";
import type { HqFile } from "../../types";
import { OwnIcon } from "../../ui/OwnIcon";
import { type Column, valueText, type World } from "../model";
import { Pill } from "../ui/Pill";
import { Address } from "./Address";
import { Linked, Person, Tick } from "./looks";
import { NumberLook } from "./NumberLook";
import { ResultLook } from "./ResultLook";

/** What a cell says, the same in every view. Shows nothing when it is empty, and leaves
    what stands there instead to the view. */
export function CellView({
  row,
  column,
  world,
  wrap = false,
}: {
  row: HqFile;
  column: Column;
  world: World<HqFile>;
  /** On as many lines as it needs, instead of one that is cut off. */
  wrap?: boolean;
}) {
  const value = world.value(row, column);
  const { names } = world;
  if (column.type === "checkbox") return <Tick on={value === true} />;
  if (value === null || value === undefined) return null;
  const several = cn("b-db-several", wrap && "flex-wrap");
  switch (column.type) {
    case "select":
    case "status":
    case "multi": {
      const options = [value]
        .flat()
        .flatMap((id) => column.options?.find((o) => o.id === id) ?? []);
      return (
        <span className={several}>
          {options.map((o) => (
            <Pill key={o.id} option={o} />
          ))}
        </span>
      );
    }
    case "person":
    case "createdBy":
    case "changedBy":
      return (
        <span className={several}>
          {(value as string[]).map((id) => (
            <Person key={id} id={id} names={names} />
          ))}
        </span>
      );
    case "files":
    case "relation":
      return (
        <span className={several}>
          {(value as string[]).map((id) => (
            <Linked key={id} id={id} names={names} />
          ))}
        </span>
      );
    case "number":
      return <NumberLook column={column} value={value as number} />;
    case "link":
    case "email":
    case "phone":
      return <Address type={column.type} text={String(value)} wrap={wrap} />;
    case "formula":
    case "rollup":
      return <ResultLook row={row} column={column} world={world} wrap={wrap} />;
    default:
      return (
        <span className={cn("b-db-words", wrap && "is-wrapped")}>
          {valueText(column, value, names)}
        </span>
      );
  }
}

/** The name of a row with its icon. A row without a name still has to be found. */
export function RowTitle({
  row,
  wrap = false,
  icon = true,
}: {
  row: Pick<HqFile, "title" | "icon">;
  wrap?: boolean;
  icon?: boolean;
}) {
  return (
    <>
      {icon && row.icon && (
        <span aria-hidden="true" className="shrink-0 leading-none">
          <OwnIcon icon={row.icon} />
        </span>
      )}
      <span className={cn("b-db-words font-medium", wrap && "is-wrapped")}>
        {row.title || <span className="b-db-quiet font-normal">Untitled</span>}
      </span>
    </>
  );
}
