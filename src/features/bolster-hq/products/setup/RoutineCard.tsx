import { ErrorText } from "../../workflows/fields";
import { clock, moment, Muted, Section, useAction } from "../parts";
import type { ProductDetail, Routine } from "../types";
import { productApi, useAllPaused } from "../useProducts";
import { SavedTime } from "./fields";
import { Button, Row } from "./pieces";

/** What it does by itself and at what time. The days are fixed: people pick the hour, or
    turn one off. */
export function RoutineCard({ detail }: { detail: ProductDetail }) {
  const { product, routines } = detail;
  const allPaused = useAllPaused();
  const waits =
    product.stage !== "on"
      ? "Nothing runs until its product manager is on."
      : product.paused
        ? "It is paused, so nothing runs by itself."
        : allPaused
          ? "Everything is paused, so nothing runs by itself."
          : "";
  return (
    <Section title="Routine">
      {waits && <Muted className="block">{waits}</Muted>}
      {routines.length > 0 && (
        <div>
          {routines.map((r) => (
            <RoutineRow key={r.kind} detail={detail} routine={r} />
          ))}
          <TimeZone detail={detail} />
        </div>
      )}
    </Section>
  );
}

function RoutineRow({
  detail,
  routine,
}: {
  detail: ProductDetail;
  routine: Routine;
}) {
  const { id, mayDecide, stage } = detail.product;
  const { kind, name, enabled, time, lastAt, lastNote } = routine;
  const { busy, error, run } = useAction();
  return (
    <Row
      title={name}
      help={routine.help}
      end={
        mayDecide ? (
          <>
            <Muted className="whitespace-nowrap">{routine.when}</Muted>
            <SavedTime
              label={`Time: ${name}`}
              value={time}
              onSave={(at) => productApi.updateRoutine(id, kind, { time: at })}
            />
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={name}
              disabled={busy}
              onClick={() =>
                run(() =>
                  productApi.updateRoutine(id, kind, { enabled: !enabled }),
                )
              }
              className={`b-btn ${enabled ? "b-btn-selected" : "b-btn-secondary"}`}
              style={{ minWidth: 44 }}
            >
              {enabled ? "On" : "Off"}
            </button>
          </>
        ) : (
          <span className="text-sm">
            {enabled
              ? `${routine.when}, ${clock(`2000-01-01T${time}`)}`
              : "Off"}
          </span>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Muted className="flex-1 min-w-40 break-words">
          {lastAt
            ? `Last ran ${moment(lastAt)}. ${lastNote}`
            : "It has not run yet."}
        </Muted>
        {mayDecide && stage === "on" && (
          <Button
            kind="quiet"
            aria-label={`Run now: ${name}`}
            disabled={busy}
            onClick={() => run(() => productApi.runRoutine(id, kind))}
            className="-mr-3"
          >
            Run now
          </Button>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </Row>
  );
}

/** "Europe/London" is "London". */
const placeOf = (zone: string) =>
  (zone.split("/").pop() ?? zone).replaceAll("_", " ");

/** Says whose clock the times are on. Someone who lives by another one can move them all
    to theirs, because times on two clocks in one list cannot be compared. */
function TimeZone({ detail }: { detail: ProductDetail }) {
  const { product, routines } = detail;
  const { busy, error, run } = useAction();
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = [...new Set(routines.map((r) => placeOf(r.timezone)))];
  const others = routines.filter((r) => r.timezone !== mine);
  const move = () =>
    run(async () => {
      for (const r of others)
        await productApi.updateRoutine(product.id, r.kind, { timezone: mine });
    });
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-3">
      <Muted>Times are in {zones.join(" and ")} time.</Muted>
      {product.mayDecide && others.length > 0 && (
        <Button kind="quiet" disabled={busy} onClick={move}>
          Use {placeOf(mine)} time
        </Button>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
