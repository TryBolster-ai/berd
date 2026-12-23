import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { day, Muted, Pill, Section } from "../parts";
import type { Bug } from "../types";

const SHOWN = 6;

/** Bugs nobody has to do anything about, newest first. They can still be opened, to read
    them again or to put them back on the list. */
export function ClosedBugs({
  title,
  bugs,
  onOpen,
}: {
  title: string;
  bugs: Bug[];
  onOpen: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  if (!bugs.length) return null;
  const closedAt = (bug: Bug) => bug.fixedAt ?? bug.reportedAt;
  const sorted = [...bugs].sort((a, b) =>
    closedAt(b).localeCompare(closedAt(a)),
  );
  return (
    <Section
      title={
        <>
          {title} <Pill>{bugs.length}</Pill>
        </>
      }
      end={
        bugs.length > SHOWN && (
          <button
            type="button"
            onClick={() => setAll(!all)}
            className="b-btn b-btn-ghost"
          >
            {all ? "See fewer" : `See all ${bugs.length}`}
          </button>
        )
      }
    >
      <ul className="divide-y divide-(--b-line-card)">
        {(all ? sorted : sorted.slice(0, SHOWN)).map((bug) => (
          <li
            key={bug.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2.5"
          >
            <FaIcon
              name="check"
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--b-pitch-600)" }}
            />
            <button
              type="button"
              onClick={() => onOpen(bug.id)}
              className="flex-1 min-w-40 text-left text-sm font-medium break-words hover:underline"
              style={{ color: "var(--b-pitch)" }}
            >
              {bug.title}
            </button>
            <Muted className="sm:w-56">
              Reported {day(bug.reportedAt)}
              {bug.nextOnly && ", next version only"}
            </Muted>
            {bug.fixedAt && (
              <Muted className="sm:w-24 text-right">
                Fixed {day(bug.fixedAt)}
              </Muted>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
