import { useEffect, useRef, useState } from "react";
import { day } from "../parts";
import { ChartDrawing } from "./ChartDrawing";
import { type ChartPlan, chartPlan, MARKER } from "./chart";
import { useWidth } from "./useWidth";
import type { ChartWeek, NumberedRelease } from "./weeks";
import {
  beforeAndAfter,
  counted,
  each,
  NOT_MEASURED,
  releaseColour,
  VERDICT,
  weekFacts,
  weekName,
} from "./words";

/** What someone points at: a week, or a change that reached customers. */
type Pointed = { week: number } | { releaseId: string } | null;

/* How many people used the product, how often each of them did, and the bugs they
   reported, week by week on one time axis, with a line through all three on the day a
   change reached customers. */
export function UsageChart({
  weeks,
  releases,
}: {
  weeks: ChartWeek[];
  releases: NumberedRelease[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const plan = chartPlan(weeks, releases, useWidth(box, 664));
  const [pointed, setPointed] = useState<Pointed>(null);
  const [atWeek, setAtWeek] = useState(weeks.length - 1);

  // On a phone many weeks are wider than the card. It opens on the newest ones.
  // biome-ignore lint/correctness/useExhaustiveDependencies: again when the width changes
  useEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [plan.width]);

  const pointAtWeek = (week: number) => {
    setAtWeek(week);
    setPointed({ week });
  };
  const leave = () => setPointed(null);
  const week = pointed && "week" in pointed ? pointed.week : null;
  const marker =
    pointed && "releaseId" in pointed
      ? plan.markers.find((m) => m.release.id === pointed.releaseId)
      : undefined;

  return (
    <div ref={box} className="overflow-x-auto b-scroll">
      <div
        className="relative rounded-(--b-radius) -outline-offset-2 outline-(--b-focus) has-[input:focus-visible]:outline-2"
        style={{ width: plan.width }}
      >
        {/* The arrow keys walk through the weeks as they would through any range, and a
            screen reader says each one. */}
        <input
          type="range"
          className="sr-only"
          aria-label="Week on the graph"
          min={0}
          max={weeks.length - 1}
          value={atWeek}
          aria-valuetext={[
            weekName(weeks[atWeek]),
            ...weekFacts(weeks[atWeek]),
          ].join(", ")}
          onChange={(e) => pointAtWeek(Number(e.target.value))}
          onFocus={() => pointAtWeek(atWeek)}
          onBlur={leave}
        />
        <p
          className="text-xs font-medium"
          style={{ color: "var(--b-pitch)", paddingLeft: plan.left }}
        >
          People using it, each week
        </p>
        <div className="relative">
          <ChartDrawing
            plan={plan}
            weeks={weeks}
            at={week}
            onPoint={pointAtWeek}
            onLeave={leave}
          />
          {plan.markers.map(({ release, number, x, y }) => {
            const point = () => setPointed({ releaseId: release.id });
            return (
              <button
                key={release.id}
                type="button"
                aria-label={`Change ${number}: ${release.title}, ${day(release.at)}, ${VERDICT[release.verdict].name}. ${beforeAndAfter(release)}`}
                onClick={point}
                onFocus={point}
                onBlur={leave}
                onPointerEnter={point}
                onPointerLeave={(e) => e.pointerType !== "touch" && leave()}
                // What can be pressed is a little larger than the circle.
                className="absolute grid place-items-center rounded-full text-xs font-medium before:absolute before:-inset-0.5"
                style={{
                  left: x - MARKER / 2,
                  top: y - MARKER / 2,
                  width: MARKER,
                  height: MARKER,
                  background: releaseColour(release),
                  color: "var(--b-white)",
                }}
              >
                {number}
              </button>
            );
          })}
          {week !== null && (
            <Readout
              x={plan.xs[week]}
              plan={plan}
              title={weekName(weeks[week])}
              facts={weekFacts(weeks[week])}
            />
          )}
          {marker && (
            <Readout
              x={marker.x}
              plan={plan}
              title={marker.release.title}
              facts={[
                `${day(marker.release.at)} · ${VERDICT[marker.release.verdict].name}`,
                beforeAndAfter(marker.release),
              ]}
            />
          )}
        </div>
        <NumbersTable weeks={weeks} releases={releases} />
      </div>
    </div>
  );
}

const READOUT = 200;

/** The numbers of what is pointed at. Beside it, on the side with more room, so that it
    never covers the place it is about. */
function Readout({
  x,
  plan: { width, people },
  title,
  facts,
}: {
  x: number;
  plan: ChartPlan;
  title: string;
  facts: string[];
}) {
  const left = x > width / 2 ? x - READOUT - 14 : x + 14;
  return (
    <div
      aria-hidden="true"
      className="b-card absolute z-10 px-3 py-2 text-xs space-y-0.5 pointer-events-none"
      style={{
        width: READOUT,
        left: Math.max(0, Math.min(width - READOUT, left)),
        // Under the markers, so that the next one can still be pointed at.
        top: people.top + 8,
        boxShadow: "var(--b-shadow-md)",
        color: "var(--b-pitch-600)",
      }}
    >
      <p className="font-medium" style={{ color: "var(--b-pitch)" }}>
        {title}
      </p>
      {facts.map((fact) => (
        <p key={fact}>{fact}</p>
      ))}
    </div>
  );
}

/** The same numbers in words, for people who do not see the graph. */
function NumbersTable({
  weeks,
  releases,
}: {
  weeks: ChartWeek[];
  releases: NumberedRelease[];
}) {
  return (
    <div className="sr-only">
      <table>
        <caption>Usage over time, week by week</caption>
        <thead>
          <tr>
            <th scope="col">Week</th>
            <th scope="col">People</th>
            <th scope="col">Uses per person</th>
            <th scope="col">Bugs reported</th>
            <th scope="col">Still open</th>
            <th scope="col">What reached customers</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => {
            const next = weeks[i + 1]?.week;
            const reached = releases.filter(
              ({ release }) =>
                release.at >= week.week && (!next || release.at < next),
            );
            return (
              <tr key={week.week}>
                <th scope="row">{weekName(week)}</th>
                <td>{counted(week.people)}</td>
                <td>
                  {week.usesEach === null ? NOT_MEASURED : each(week.usesEach)}
                </td>
                <td>{week.open + week.fixed}</td>
                <td>{week.open}</td>
                <td>
                  {reached
                    .map((r) => `Change ${r.number}, ${r.release.title}`)
                    .join(". ") || "Nothing"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
