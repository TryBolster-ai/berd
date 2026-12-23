import { Face } from "../../panels/people";
import { Tick } from "../cells/looks";
import { GROUP_NAMES } from "../cells/OptionsEditor";
import {
  asDate,
  dateText,
  type GroupBy,
  isDay,
  NOTHING,
  numberText,
  type StatusGroup,
} from "../model";
import { today } from "../store/clock";
import { monthName } from "../ui/MonthGrid";
import { Pill } from "../ui/Pill";
import type { ViewHere } from "../ViewContext";

/** The column a view is grouped by. */
export const groupColumn = ({ view, database }: ViewHere) =>
  database.props.columns.find((c) => c.id === view.group?.column);

/** What a group is called, in words. */
export function groupWords(here: ViewHere, key: string): string {
  const column = groupColumn(here);
  const { names } = here.world;
  if (!column) return "";
  if (key === NOTHING) return `No ${column.name.toLowerCase()}`;
  if (key.startsWith("group:"))
    return GROUP_NAMES[key.slice(6) as StatusGroup] ?? key;
  const option = column.options?.find((o) => o.id === key);
  if (option) return option.name || "Untitled";
  switch (here.world.kindOf(here.databaseId, column)) {
    case "people":
      return names.person(key);
    case "rows":
      return names.file(key) || "Not available";
    case "date":
      return isDay(key) ? spanName(key, here.view.group?.by) : key;
    case "number":
      return numberText(
        Number(key),
        here.world.formatOf(here.databaseId, column),
        names.locale,
      );
    case "checkbox":
      return key === "yes" ? "Ticked" : "Not ticked";
    default:
      return key;
  }
}

function spanName(day: string, by: GroupBy | undefined) {
  if (by === "year") return String(asDate(day).getFullYear());
  if (by === "month") return monthName(day);
  const text = dateText({ start: day }, { format: "relative", today: today() });
  return by === "week" ? `Week of ${dateText({ start: day })}` : text;
}

/** The same with its colour, face or tick. */
export function GroupName({ here, name }: { here: ViewHere; name: string }) {
  const column = groupColumn(here);
  const words = groupWords(here, name);
  const option = column?.options?.find((o) => o.id === name);
  if (option) return <Pill option={option} />;
  const kind = column && here.world.kindOf(here.databaseId, column);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
      {name !== NOTHING && kind === "people" && <Face id={name} size={20} />}
      {kind === "checkbox" && <Tick on={name === "yes"} />}
      <span className={name === NOTHING ? "b-db-quiet truncate" : "truncate"}>
        {words}
      </span>
    </span>
  );
}
