import { useState } from "react";
import { AppLogo } from "../../apps/AppLogo";
import { webAddress } from "../../apps/webAddress";
import { FaIcon } from "../../components/FaIcon";
import { useMay } from "../../lib/permissions";
import { openExternalUrl } from "../../platform/bridge";
import { day, Empty, Muted, Pill, Section } from "../parts";
import type { PersonUsage, ProductDetail } from "../types";
import { alone, linePath } from "./chart";
import { SendNumbersButton } from "./SendNumbersDialog";
import { addWeeks, mondayOf } from "./weeks";
import { count } from "./words";

const SHOWN = 30;

/* Who used the product, and the way to a recording of them doing it. It does not pick
   the recordings worth watching and cannot play one: HQ only has their addresses. */
export function SessionsPage({
  detail: { product, people },
}: {
  detail: ProductDetail;
}) {
  const mayConnect = useMay("admin");
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const wanted = search.trim().toLowerCase();
  const found = [...people]
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
    .filter((p) => `${p.name} ${p.company}`.toLowerCase().includes(wanted));

  if (!people.length)
    return (
      <Section title="Usage by person">
        <Empty
          action={mayConnect && <SendNumbersButton handle={product.handle} />}
        >
          Nobody to show yet. It fills when Bolster's server sends a list of
          persons with the weekly numbers: who used it, how often, and the link
          to their recording.
        </Empty>
      </Section>
    );
  return (
    <>
      <Section
        title={
          <>
            Usage by person <Pill>{count(people.length)}</Pill>
          </>
        }
        help="Uses each week, last 8 weeks"
        end={
          <label className="b-input focus-override flex items-center gap-2 px-2.5 focus-within:outline-2 outline-(--b-focus)">
            <FaIcon
              name="search"
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: "var(--b-pitch-600)" }}
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Find a person or a company"
              placeholder="Find a person"
              className="bg-transparent outline-none [box-shadow:none] text-sm py-1.5 w-40"
            />
          </label>
        }
      >
        {found.length ? (
          <ul className="divide-y divide-(--b-line-card)">
            {(all ? found : found.slice(0, SHOWN)).map((person) => (
              <PersonRow key={person.personId} person={person} />
            ))}
          </ul>
        ) : (
          <Empty>Nobody here is called that, and no company is.</Empty>
        )}
        {!all && found.length > SHOWN && (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="b-btn b-btn-ghost"
          >
            Show all {count(found.length)}
          </button>
        )}
      </Section>
      <p
        className="flex items-start gap-2 px-0.5"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="lock" className="w-3.5 h-3.5 shrink-0 mt-px" />
        <Muted>
          Bolster says who used what. The recording stays in LogRocket or
          PostHog, and HQ keeps only the link to it.
        </Muted>
      </p>
    </>
  );
}

function PersonRow({ person }: { person: PersonUsage }) {
  // The address comes from outside HQ, so anything that is not a web page gets no button.
  const recording = webAddress(person.recordingUrl);
  // On a phone the line and the number go under the name.
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
      <AppLogo name={person.name} size={28} />
      <p className="flex-1 min-w-40 break-words">
        <span
          className="text-sm font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          {person.name}
        </span>{" "}
        <Muted>{person.company}</Muted>
      </p>
      <WeeksLine weeks={person.weeks} />
      <span
        className="text-xs w-32 order-1 sm:order-none"
        style={{ color: "var(--b-pitch)" }}
      >
        {count(person.uses)} {person.uses === 1 ? "use" : "uses"}{" "}
        {whenWas(person.weeks[person.weeks.length - 1]?.week)}
      </span>
      <span className="sm:w-20 flex justify-end">
        {recording && (
          <button
            type="button"
            onClick={() => void openExternalUrl(recording)}
            aria-label={`Watch ${person.name}`}
            className="b-btn b-btn-secondary"
          >
            <FaIcon name="play" className="w-3 h-3" />
            Watch
          </button>
        )}
      </span>
    </li>
  );
}

/** The server counts a person's uses in the newest week it was sent, which is not last
    week when Bolster stopped sending. */
function whenWas(week: string | undefined) {
  const thisWeek = mondayOf(new Date());
  if (!week || week === addWeeks(thisWeek, -1)) return "last week";
  return week === thisWeek ? "this week so far" : `in the week of ${day(week)}`;
}

const WIDTH = 120;
const HEIGHT = 24;

/** Eight weeks, from zero up to this person's own busiest one. It shows whether someone
    uses it more or less, not who uses it most. */
function WeeksLine({ weeks }: { weeks: PersonUsage["weeks"] }) {
  const newest = weeks[weeks.length - 1]?.week ?? mondayOf(new Date());
  const uses = Array.from(
    { length: 8 },
    (_, i) =>
      weeks.find((w) => w.week === addWeeks(newest, i - 7))?.uses ?? null,
  );
  const most = Math.max(1, ...uses.map((u) => u ?? 0));
  const points = uses.map((u, i) =>
    u === null
      ? null
      : {
          x: 4 + (i * (WIDTH - 8)) / 7,
          y: HEIGHT - 4 - (u / most) * (HEIGHT - 8),
        },
  );
  const end = points.findLast((p) => p !== null);
  return (
    <>
      <svg
        aria-hidden="true"
        width={WIDTH}
        height={HEIGHT}
        className="shrink-0 order-1 sm:order-none"
        fill="var(--b-blueprint)"
      >
        <path
          d={linePath(points)}
          fill="none"
          stroke="var(--b-blueprint)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {[...new Set([...alone(points), ...(end ? [end] : [])])].map(
          ({ x, y }) => (
            <circle key={x} cx={x} cy={y} r={3} />
          ),
        )}
      </svg>
      <span className="sr-only">
        Uses in each of these 8 weeks:{" "}
        {uses.map((u) => u ?? "not measured").join(", ")}
      </span>
    </>
  );
}
