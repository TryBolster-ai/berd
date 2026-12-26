import { Empty, Muted, Pill, Section } from "../parts";
import type { Product } from "../types";
import { openProduct } from "../useProducts";
import { lastFourWeeks } from "./weeks";
import { count, NOT_MEASURED } from "./words";

/** How often people set out to do the one thing the product is for, and got there. */
export function NorthStarCard({
  product: { id, spec, usage },
  now,
}: {
  product: Product;
  now: Date;
}) {
  const star = spec.northStar;
  if (!star)
    return (
      <Section title="North star">
        <Empty
          action={
            <button
              type="button"
              onClick={() => openProduct(id, { tab: "spec" })}
              className="b-btn b-btn-secondary"
            >
              Open the spec
            </button>
          }
        >
          It has no north star yet, so nothing says what people should get done
          with it.
        </Empty>
      </Section>
    );
  const four = lastFourWeeks(usage, star.name, now);
  const most = Math.max(
    four.started ?? 0,
    four.finished ?? 0,
    four.failed ?? 0,
  );
  return (
    <Section
      title="North star"
      help={star.name}
      end={
        <Pill tone="info">
          {four.weeks === 0 || four.weeks === 4
            ? "Last 4 weeks"
            : `${four.weeks} of 4 weeks`}
        </Pill>
      }
    >
      {star.why && <Muted className="block">{star.why}</Muted>}
      <dl className="space-y-3">
        <Bar label="Started" value={four.started} most={most} />
        <Bar label="Finished" value={four.finished} most={most} />
        <Bar label="Failed" value={four.failed} most={most} bad />
      </dl>
    </Section>
  );
}

function Bar({
  label,
  value,
  most,
  bad,
}: {
  label: string;
  value: number | null;
  most: number;
  bad?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <dt className="w-20 shrink-0 text-sm" style={{ color: "var(--b-pitch)" }}>
        {label}
      </dt>
      {value === null ? (
        <dd>
          <Muted>{NOT_MEASURED}</Muted>
        </dd>
      ) : (
        <dd className="flex-1 flex items-center gap-3">
          <span
            className="flex-1 h-2 rounded-full overflow-hidden"
            style={{ background: "var(--b-cement-200)" }}
          >
            <span
              className="block h-full rounded-full"
              style={{
                width: `${most ? (value / most) * 100 : 0}%`,
                // Something that happened is never drawn as nothing.
                minWidth: value ? 4 : 0,
                background: bad ? "var(--b-danger-ink)" : "var(--b-blueprint)",
              }}
            />
          </span>
          <Muted className="w-14 text-right tabular-nums font-medium">
            {count(value)}
          </Muted>
        </dd>
      )}
    </div>
  );
}
