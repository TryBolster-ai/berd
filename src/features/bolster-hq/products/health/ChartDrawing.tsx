import type { ReactNode } from "react";
import { FaIcon } from "../../components/FaIcon";
import {
  alone,
  AXIS_GAP,
  BUG_STEP,
  type ChartPlan,
  END_GAP,
  linePath,
  type Plot,
  type Point,
} from "./chart";
import type { ChartWeek } from "./weeks";
import {
  axisDay,
  count,
  each,
  NOT_MEASURED,
  releaseColour,
  soFar,
} from "./words";

const TITLE = {
  fill: "var(--b-pitch)",
  fontSize: 12,
  fontWeight: 500,
  // A change's line can run behind a title, which stays readable on the card's colour.
  stroke: "var(--b-white)",
  strokeWidth: 4,
  paintOrder: "stroke",
} as const;
const SMALL = { fill: "var(--b-pitch-600)", fontSize: 12 } as const;

/* The drawing of the usage graph, by hand, because it is the only one HQ has. It is
   hidden from screen readers, which get the same numbers as a table. */
export function ChartDrawing({
  plan,
  weeks,
  at,
  onPoint,
  onLeave,
}: {
  plan: ChartPlan;
  weeks: ChartWeek[];
  /** The week that is pointed at. */
  at: number | null;
  onPoint: (week: number) => void;
  onLeave: () => void;
}) {
  const { left, right, uses, bugsBase } = plan;
  return (
    <>
      <svg
        aria-hidden="true"
        width={plan.width}
        height={plan.height}
        className="block"
        onPointerMove={(e) =>
          onPoint(
            plan.weekAt(
              e.clientX - e.currentTarget.getBoundingClientRect().left,
            ),
          )
        }
        onPointerLeave={(e) => e.pointerType !== "touch" && onLeave()}
      >
        {/* So that the empty places can be pointed at too. */}
        <rect width={plan.width} height={plan.height} fill="transparent" />
        <Grid plot={plan.people} left={left} right={right} />
        <Grid plot={uses} left={left} right={right} />
        {plan.markers.map(({ release, x, y }) => (
          <line
            key={release.id}
            x1={x}
            x2={x}
            y1={y}
            y2={bugsBase}
            stroke={releaseColour(release)}
            strokeOpacity={0.45}
          />
        ))}
        {at !== null && (
          <line
            x1={plan.xs[at]}
            x2={plan.xs[at]}
            y1={plan.people.top}
            y2={bugsBase}
            stroke="var(--b-line-input-hover)"
          />
        )}
        <Line
          plot={plan.people}
          at={at}
          values={weeks.map((w) => w.people)}
          say={count}
        />
        <text x={left} y={uses.top - 14} style={TITLE}>
          Uses per person, each week
        </text>
        <Line
          plot={uses}
          at={at}
          values={weeks.map((w) => w.usesEach)}
          say={each}
        />
        <text x={left} y={uses.bottom + 40} style={TITLE}>
          Bugs reported, each week
        </text>
        <line
          x1={left}
          x2={right}
          y1={bugsBase}
          y2={bugsBase}
          stroke="var(--b-line-card)"
        />
        {plan.labelled.map((i) => (
          <text
            key={weeks[i].week}
            x={plan.xs[i]}
            y={bugsBase + 20}
            textAnchor="middle"
            style={SMALL}
          >
            {axisDay(weeks[i].week)}
          </text>
        ))}
        <text
          x={plan.xs[weeks.length - 1]}
          y={bugsBase + 20}
          textAnchor="middle"
          style={SMALL}
        >
          Now
        </text>
      </svg>
      {plan.stacks.map((stack, i) => (
        <BugStack
          key={weeks[i].week}
          x={plan.xs[i]}
          bottom={plan.height - bugsBase + 2}
          {...stack}
        />
      ))}
    </>
  );
}

function Grid({
  plot,
  left,
  right,
}: {
  plot: Plot;
  left: number;
  right: number;
}) {
  if (!plot.ticks.length)
    return (
      <text x={left} y={(plot.top + plot.bottom) / 2} style={SMALL}>
        {NOT_MEASURED}
      </text>
    );
  return plot.ticks.map(({ y, value, label }) => (
    <g key={value}>
      <line x1={left} x2={right} y1={y} y2={y} stroke="var(--b-line-card)" />
      <text x={left - AXIS_GAP} y={y + 4} textAnchor="end" style={SMALL}>
        {label}
      </text>
    </g>
  ));
}

/** One line, with the number of the last week that is over at its end. The graph ends
    with this week, which is not over, so it is a dot of its own that says "so far". Joined
    to the line, every Monday would look like people left. */
function Line({
  plot: { points },
  values,
  say,
  at,
}: {
  plot: Plot;
  values: (number | null)[];
  say: (value: number) => string;
  at: number | null;
}) {
  const now = points.length - 1;
  const over = points.slice(0, now);
  const last = over.findLastIndex((p) => p !== null);
  const thisWeek = points[now];
  const label = (week: number) => say(values[week] ?? 0);
  return (
    <>
      <path
        d={linePath(over)}
        fill="none"
        stroke="var(--b-blueprint)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {alone(over).map((p) => (
        <Dot key={p.x} at={p} />
      ))}
      <Dot at={at === null ? null : points[at]} />
      <Dot at={over[last]}>
        {/* Above its dot when this week is drawn, which would be in its way. */}
        {(p) => (
          <text
            x={thisWeek ? p.x : p.x + END_GAP}
            y={thisWeek ? p.y - 10 : p.y + 4}
            textAnchor={thisWeek ? "middle" : "start"}
            style={TITLE}
          >
            {label(last)}
          </text>
        )}
      </Dot>
      <Dot at={thisWeek} hollow>
        {(p) => (
          <text x={p.x + END_GAP} y={p.y + 4} style={TITLE}>
            {soFar(label(now))}
          </text>
        )}
      </Dot>
    </>
  );
}

function Dot({
  at,
  hollow,
  children,
}: {
  at: Point | null | undefined;
  hollow?: boolean;
  children?: (at: Point) => ReactNode;
}) {
  if (!at) return null;
  return (
    <>
      <circle
        cx={at.x}
        cy={at.y}
        r={hollow ? 4 : 5}
        fill={hollow ? "var(--b-white)" : "var(--b-blueprint)"}
        stroke={hollow ? "var(--b-blueprint)" : "var(--b-white)"}
        strokeWidth={2}
      />
      {children?.(at)}
    </>
  );
}

/** One little bug for each one reported that week, open ones red and on top. */
function BugStack({
  x,
  bottom,
  red,
  grey,
  more,
}: {
  x: number;
  bottom: number;
  red: number;
  grey: number;
  more: number;
}) {
  if (!red && !grey) return null;
  const colours = [
    ...Array<string>(red).fill("var(--b-danger-ink)"),
    ...Array<string>(grey).fill("var(--b-pitch-500)"),
  ];
  return (
    <span
      aria-hidden="true"
      className="absolute flex flex-col items-center pointer-events-none text-[11px] leading-4"
      style={{
        left: x,
        bottom,
        transform: "translateX(-50%)",
        background: "var(--b-white)",
        color: "var(--b-pitch-600)",
      }}
    >
      {more > 0 && `+${more}`}
      {colours.map((colour, row) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: they differ in nothing else
          key={row}
          className="grid place-items-center"
          style={{ height: BUG_STEP, color: colour }}
        >
          <FaIcon name="bug" className="w-3.5 h-3.5" />
        </span>
      ))}
    </span>
  );
}
