import { day, Muted, Pill, plural } from "../parts";
import type { Bug, Product } from "../types";
import { daysToFix, isOpen } from "./bugs";
import { Tile } from "./Tile";
import { addWeeks, lastFourWeeks, lastWeek, mondayOf } from "./weeks";
import { count, counted, NOT_MEASURED } from "./words";

/** The four product health KPIs at the top of Overview. */
export function UsageTiles({
  product,
  bugs,
  now,
}: {
  product: Product;
  bugs: Bug[];
  now: Date;
}) {
  const { usage, spec } = product;
  const week = lastWeek(usage, now);
  const prevMonday = addWeeks(mondayOf(now), -2);
  const prev = usage.find((u) => u.week === prevMonday);
  const delta =
    week && prev && prev.people > 0
      ? Math.round(((week.people - prev.people) / prev.people) * 100)
      : null;

  const missing = usage.length
    ? `Last counted in the week of ${day(usage[usage.length - 1].week)}`
    : undefined;
  const star = lastFourWeeks(usage, spec.northStar?.name, now);

  const openBugs = bugs.filter(isOpen);
  const stopping = openBugs.filter((b) => b.stopsWork).length;
  const fix = daysToFix(bugs);

  return (
    <>
      <Tile
        label="People last week"
        value={
          !week
            ? NOT_MEASURED
            : week.everyone === null
              ? count(week.people)
              : `${count(week.people)} of ${count(week.everyone)}`
        }
        end={
          delta !== null ? (
            <Pill tone={delta >= 0 ? "info" : "warn"}>
              {delta >= 0 ? `+${delta}%` : `${delta}%`}
            </Pill>
          ) : undefined
        }
        note={
          !week
            ? missing
            : week.firstTime === null
              ? undefined
              : `${count(week.firstTime)} for the first time`
        }
      />
      {spec.northStar ? (
        <Tile
          label="North star (4 weeks)"
          value={counted(star.finished)}
          end={
            <Muted className="truncate max-w-36">{spec.northStar.name}</Muted>
          }
          note={
            star.weeks > 0 && star.weeks < 4
              ? `${star.weeks} of the last 4 weeks counted`
              : undefined
          }
        />
      ) : (
        <Tile label="North star (4 weeks)" value="Not picked yet" />
      )}
      <Tile
        label="Open bugs"
        value={String(openBugs.length)}
        end={
          stopping > 0 ? (
            <Pill tone="bad">
              {stopping} {stopping === 1 ? "stops work" : "stop work"}
            </Pill>
          ) : undefined
        }
      />
      <Tile
        label="Median time to fix"
        value={fix ? plural(fix.days, "day") : "No fixes yet"}
        end={
          fix ? <Muted>last {plural(fix.of, "fix", "fixes")}</Muted> : undefined
        }
      />
    </>
  );
}
