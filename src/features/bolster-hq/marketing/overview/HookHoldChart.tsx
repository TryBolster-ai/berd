import { times } from "../format";
import { QUIET, STRONG, SUNKEN } from "../parts";
import type { AdCreative } from "../types";

/* The chart is 540 by 232. A dot goes from 44 to 502 across and from 184 up to 38. */
const CROSS = { x: 245, y: 106 };
const within = (n: number, from: number, to: number) =>
  Math.max(from, Math.min(to, n));

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
const touch = (a: Box, b: Box, gap: number) =>
  a.x1 < b.x2 + gap &&
  a.x2 + gap > b.x1 &&
  a.y1 < b.y2 + gap &&
  a.y2 + gap > b.y1;

const COLORS = {
  winner: "#16a34a",
  gem: "#2b6bff",
  dropOff: "#d97706",
  loser: "#dc2626",
};
const colorOf = ({ hookRate, holdRate }: AdCreative["metrics"]) =>
  hookRate >= 25
    ? holdRate >= 40
      ? COLORS.winner
      : COLORS.dropOff
    : holdRate >= 40
      ? COLORS.gem
      : COLORS.loser;

interface Dot {
  creative: AdCreative;
  x: number;
  y: number;
  r: number;
  text: string;
}
interface Label {
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
}

const dotOf = (creative: AdCreative): Dot => {
  const { hookRate, holdRate, spendUsd, roas } = creative.metrics;
  return {
    creative,
    x: within(44 + (hookRate / 55) * 460, 44, 502),
    y: within(196 - (holdRate / 65) * 166, 38, 184),
    r: within(6 + Math.sqrt(spendUsd / 140), 7, 13),
    text: `${creative.code} (${times(roas, 1)})`,
  };
};

/** Puts the name of each dot beside, above, below or before it: the first place where it
    covers no other dot or name. */
function placeLabels(dots: Dot[]): Label[] {
  const placed: Box[] = [];
  return dots.map((dot) => {
    const { x, y, r } = dot;
    const width = dot.text.length * 6.4;
    const at = (
      label: Label,
      left: number,
      top: number,
    ): { label: Label; box: Box } => ({
      label,
      box: { x1: left, x2: left + width, y1: top, y2: top + 14 },
    });
    const places = [
      at({ x: x + r + 6, y: y + 4, anchor: "start" }, x + r + 6, y - 8),
      at({ x, y: y - r - 6, anchor: "middle" }, x - width / 2, y - r - 18),
      at({ x, y: y + r + 14, anchor: "middle" }, x - width / 2, y + r + 2),
      at({ x: x - r - 6, y: y + 4, anchor: "end" }, x - r - 6 - width, y - 8),
    ];
    const isFree = ({ box }: (typeof places)[number]) =>
      box.x1 >= 34 &&
      box.x2 <= 532 &&
      box.y1 >= 32 &&
      box.y2 <= 186 &&
      !placed.some((other) => touch(box, other, 3)) &&
      !dots.some(
        (d) =>
          d !== dot &&
          touch(
            box,
            { x1: d.x - d.r, x2: d.x + d.r, y1: d.y - d.r, y2: d.y + d.r },
            3,
          ),
      );
    const chosen = places.find(isFree) ?? places[1];
    placed.push(chosen.box);
    return chosen.label;
  });
}

/** Which ads people stop for, and which they then go on watching. */
export function HookHoldChart({
  creatives,
  onOpen,
}: {
  creatives: AdCreative[];
  onOpen: (id: string) => void;
}) {
  const dots = creatives
    .filter(
      (c) => ["live", "winner"].includes(c.stage) && c.metrics.hookRate > 0,
    )
    .map(dotOf);
  const labels = placeLabels(dots);
  return (
    <section
      aria-label="Hook and hold of each ad"
      className="lg:col-span-7 b-card p-4 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium" style={STRONG}>
          Hook and hold
        </h2>
        <span className="text-[11px]" style={QUIET}>
          Last 30 days
        </span>
      </div>
      {dots.length === 0 ? (
        <p
          className="rounded-(--b-radius) p-6 text-center text-xs"
          style={{ ...SUNKEN, ...QUIET }}
        >
          No video ad has numbers yet. HQ knows an ad by the code of its cut,
          such as AD-101, in the name of the ad.
        </p>
      ) : (
        <div
          className="rounded-(--b-radius) p-2 overflow-hidden"
          style={SUNKEN}
        >
          <svg
            viewBox="0 0 540 232"
            className="w-full h-56 select-none"
            role="img"
            aria-label="How many people stop for each ad, across, and how many of them stay, upwards"
          >
            <line
              x1={CROSS.x}
              y1="12"
              x2={CROSS.x}
              y2="204"
              stroke="var(--b-line-input)"
              strokeDasharray="4 4"
            />
            <line
              x1="30"
              y1={CROSS.y}
              x2="525"
              y2={CROSS.y}
              stroke="var(--b-line-input)"
              strokeDasharray="4 4"
            />
            <text x="40" y="28" fontSize="11" fill="var(--b-blueprint-400)">
              Hidden gems: new hook
            </text>
            <text x="258" y="28" fontSize="11" fill="var(--b-success-ink)">
              Winners: make more
            </text>
            <text x="40" y="200" fontSize="11" fill="var(--b-danger-ink)">
              Nobody stops or stays
            </text>
            <text x="258" y="200" fontSize="11" fill="var(--b-orange-900)">
              People leave: shorten it
            </text>
            <text x="205" y="222" fontSize="11" fill="var(--b-pitch-500)">
              Watched 3 seconds (25% and more on the right)
            </text>
            {dots.map(({ creative: c, x, y, r, text }, i) => (
              // biome-ignore lint/a11y/useSemanticElements: a dot of a drawing cannot be a button
              <g
                key={c.id}
                role="button"
                tabIndex={0}
                aria-label={`${c.code} ${c.title}`}
                className="cursor-pointer outline-none"
                onClick={() => onOpen(c.id)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  onOpen(c.id);
                }}
              >
                <title>
                  {`${c.code} ${c.title}: ${c.metrics.hookRate}% watch 3 seconds, ${c.metrics.holdRate}% of them see half, ${times(c.metrics.roas)}`}
                </title>
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill={colorOf(c.metrics)}
                  fillOpacity={0.86}
                  stroke="var(--b-white)"
                  strokeWidth={1.5}
                />
                <text
                  x={labels[i].x}
                  y={labels[i].y}
                  textAnchor={labels[i].anchor}
                  fontSize="11"
                  fontWeight="500"
                  fill="var(--b-pitch)"
                >
                  {text}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}
    </section>
  );
}
