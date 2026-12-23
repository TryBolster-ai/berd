import { type ChartWeek, type NumberedRelease, WEEK } from "./weeks";
import { axisNumbers, count, each, soFar } from "./words";

/* Where everything on the usage graph goes, in pixels. People and uses per person are
   different things, so each has a plot and a scale of its own, one under the other on
   one time axis. They never share an axis, where the way they cross would mean nothing. */

/** Between the numbers of an axis and its lines. */
export const AXIS_GAP = 8;
/** Between the last point and the number beside it. */
export const END_GAP = 10;
const PLOT = 128;
/** Between two plots, with the title of the next one in it. */
const GAP = 54;
/** A bug and the space above it. */
export const BUG_STEP = 16;
const MOST_BUGS = 4;
export const MARKER = 20;
/** The least a week can take and still hold a bug. Below it the graph scrolls. */
const LEAST_WEEK = 14;
const LABEL = 56;

/** About how wide small text is, and rather too wide: room that was fixed cut the first
    digits off as soon as a thousand people used something. */
const roomFor = (texts: string[]) =>
  Math.max(
    0,
    ...texts.map((text) =>
      [...text].reduce((sum, c) => sum + (/[\s.,]/.test(c) ? 4 : 7.5), 0),
    ),
  );

export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

/** Round numbers around the values, four at most. It need not start at zero, because a
    line shows how something moves. null when there is nothing to show. */
export function scaleOf(
  values: (number | null)[],
  smallestStep: number,
): Scale | null {
  const known = values.filter((v) => v !== null);
  if (!known.length) return null;
  for (let power = smallestStep; ; power *= 10)
    for (const times of [1, 2, 5]) {
      const step = power * times;
      const from = Math.floor(Math.min(...known) / step);
      const to = Math.max(Math.ceil(Math.max(...known) / step), from + 1);
      if (to - from > 3) continue;
      const ticks = Array.from({ length: to - from + 1 }, (_, i) =>
        Number(((from + i) * step).toFixed(1)),
      );
      return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
    }
}

export interface Point {
  x: number;
  y: number;
}

/** A line through the points. A week nobody counted is a gap in it, never a zero. */
export function linePath(points: (Point | null)[]): string {
  let drawing = false;
  let path = "";
  for (const point of points) {
    if (point)
      path += `${drawing ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)} `;
    drawing = point !== null;
  }
  return path.trim();
}

/** Points with a gap on both sides, which a line alone would not show. */
export const alone = (points: (Point | null)[]) =>
  points.filter(
    (point, i): point is Point =>
      point !== null && !points[i - 1] && !points[i + 1],
  );

/** Which row each marker goes in, so that two changes a day apart do not cover each
    other. 0 is the row next to the plot. */
export function rowsFor(xs: number[], room: number): number[] {
  const last: number[] = [];
  return xs.map((x) => {
    const free = last.findIndex((taken) => x - taken >= room);
    const row = free < 0 ? last.length : free;
    last[row] = x;
    return row;
  });
}

/** The bugs of one week as they are stacked: open ones on top, and never left out for a
    fixed one when there are too many to draw. */
export function bugStack({ open, fixed }: Pick<ChartWeek, "open" | "fixed">) {
  const red = Math.min(open, MOST_BUGS);
  const grey = Math.min(fixed, MOST_BUGS - red);
  return { red, grey, more: open + fixed - red - grey };
}

export interface Plot {
  top: number;
  bottom: number;
  ticks: { y: number; value: number; label: string }[];
  points: (Point | null)[];
}

function plot(
  values: (number | null)[],
  scale: Scale | null,
  labels: string[],
  xs: number[],
  top: number,
): Plot {
  const bottom = top + PLOT;
  if (!scale) return { top, bottom, ticks: [], points: values.map(() => null) };
  const y = (value: number) =>
    bottom - ((value - scale.min) / (scale.max - scale.min)) * PLOT;
  return {
    top,
    bottom,
    ticks: scale.ticks.map((value, i) => ({
      y: y(value),
      value,
      label: labels[i],
    })),
    points: values.map((value, i) =>
      value === null ? null : { x: xs[i], y: y(value) },
    ),
  };
}

export function chartPlan(
  weeks: ChartWeek[],
  releases: NumberedRelease[],
  room: number,
) {
  const counts = weeks.map((w) => w.people);
  const uses = weeks.map((w) => w.usesEach);
  const scales = [scaleOf(counts, 1), scaleOf(uses, 0.1)];
  const labels = scales.map((scale) => axisNumbers(scale?.ticks ?? []));
  const left = AXIS_GAP + roomFor(labels.flat());
  const right =
    END_GAP +
    roomFor([
      soFar(count(counts[counts.length - 1] ?? 0)),
      soFar(each(uses[uses.length - 1] ?? 0)),
    ]);
  const width = Math.max(room, left + right + weeks.length * LEAST_WEEK);
  const slot = (width - left - right) / weeks.length;
  const xs = weeks.map((_, i) => left + (i + 0.5) * slot);
  const start = Date.parse(weeks[0].week);
  const markerXs = releases.map(
    ({ release }) => left + ((Date.parse(release.at) - start) / WEEK) * slot,
  );
  const rows = rowsFor(markerXs, MARKER + 2);
  const top = releases.length
    ? 38 + Math.max(...rows) * (MARKER + 2)
    : BUG_STEP / 2;

  const peoplePlot = plot(counts, scales[0], labels[0], xs, top);
  const usesPlot = plot(
    uses,
    scales[1],
    labels[1],
    xs,
    peoplePlot.bottom + GAP,
  );
  const stacks = weeks.map(bugStack);
  const tallest = Math.max(
    1,
    ...stacks.map((s) => s.red + s.grey + (s.more ? 1 : 0)),
  );
  const bugsBase = usesPlot.bottom + GAP + tallest * BUG_STEP + 4;

  const every = Math.ceil(LABEL / slot);
  const now = weeks.length - 1;
  return {
    width,
    left,
    right: width - right,
    height: bugsBase + 26,
    xs,
    people: peoplePlot,
    uses: usesPlot,
    bugsBase,
    stacks,
    markers: releases.map((numbered, i) => ({
      ...numbered,
      x: markerXs[i],
      y: top - 18 - rows[i] * (MARKER + 2),
    })),
    /** Weeks with their date under them. The last one says "Now" instead. */
    labelled: weeks.flatMap((_, i) =>
      i % every === 0 && xs[now] - xs[i] >= LABEL ? [i] : [],
    ),
    /** The week under a place on the graph, for pointing at it. */
    weekAt: (x: number) =>
      Math.min(now, Math.max(0, Math.floor((x - left) / slot))),
  };
}
export type ChartPlan = ReturnType<typeof chartPlan>;
