import { day } from "../parts";
import type { Product } from "../types";
import { Tile } from "./Tile";
import { lastFourWeeks, lastWeek, usesEach } from "./weeks";
import { count, counted, each, NOT_MEASURED } from "./words";

/** The four numbers that say how the product is doing. All are of weeks that are over. */
export function UsageTiles({ product, now }: { product: Product; now: Date }) {
  const { usage, spec, keeps } = product;
  const week = lastWeek(usage, now);
  const missing = `Last counted in the week of ${day(usage[usage.length - 1].week)}`;
  const star = lastFourWeeks(usage, spec.northStar?.name, now);
  return (
    <>
      <Tile
        value={
          !week
            ? NOT_MEASURED
            : week.everyone === null
              ? count(week.people)
              : `${count(week.people)} of ${count(week.everyone)}`
        }
        label="People used it last week"
        note={
          !week
            ? missing
            : week.firstTime === null
              ? undefined
              : `${count(week.firstTime)} of them for the first time`
        }
      />
      <UsesTile product={product} now={now} />
      {spec.northStar ? (
        <Tile
          value={counted(star.finished)}
          label={spec.northStar.name}
          note={
            star.weeks === 0 || star.weeks === 4
              ? "Its north star, last 4 weeks"
              : `Its north star, ${star.weeks} of the last 4 weeks counted`
          }
        />
      ) : (
        <Tile value="Not picked yet" label="North star" />
      )}
      {/* Not "working": a person read them, and nothing tries them by itself yet. */}
      <Tile
        value={`${keeps.confirmed} confirmed`}
        label="Must-keeps"
        note={
          keeps.unread
            ? `${keeps.unread} more to read`
            : "Read by a person, not tried by HQ yet"
        }
      />
    </>
  );
}

function UsesTile({
  product: { usage },
  now,
}: {
  product: Product;
  now: Date;
}) {
  const last = usesEach(lastWeek(usage, now));
  const first = usage.find((u) => usesEach(u) !== null);
  const before = usesEach(first);
  // The same once rounded is not a change anyone should read something into.
  const moved =
    last !== null && before !== null && each(last) !== each(before)
      ? `${last > before ? "Up" : "Down"} from ${each(before)} in the week of ${day(first?.week ?? "")}`
      : undefined;
  return (
    <Tile
      value={last === null ? NOT_MEASURED : each(last)}
      label="Uses per person last week"
      note={moved}
    />
  );
}
