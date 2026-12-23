import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { day, Muted, Pill, plural } from "../parts";
import type { Release } from "../types";
import type { NumberedRelease } from "./weeks";
import { beforeAndAfter, releaseColour, VERDICT } from "./words";

/** What each change did, beside the graph and with the same numbers as on it. Changes the
    graph has no room for have no number, and stay behind a button. */
export function ReleaseList({
  shown,
  older,
}: {
  shown: NumberedRelease[];
  older: Release[];
}) {
  const [all, setAll] = useState(false);
  const newest = (shown[shown.length - 1]?.release ?? older[older.length - 1])
    ?.id;
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="b-h text-sm">What reached customers</h3>
        <Muted>2 weeks before, then weeks 3 and 4 after</Muted>
      </div>
      {!shown.length && (
        <Muted className="block py-2.5">
          {older.length
            ? "No change in these weeks"
            : "No change has reached customers yet. Each one gets a number on the graph."}
        </Muted>
      )}
      {older.length > 0 && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          aria-expanded={all}
          className="b-btn b-btn-ghost -ml-3"
        >
          {all ? "Hide older" : `Show older (${older.length})`}
        </button>
      )}
      <ol className="divide-y divide-(--b-line-card)">
        {all &&
          older.map((release) => (
            <Entry
              key={release.id}
              release={release}
              isNewest={release.id === newest}
            />
          ))}
        {shown.map(({ release, number }) => (
          <Entry
            key={release.id}
            release={release}
            number={number}
            isNewest={release.id === newest}
          />
        ))}
      </ol>
    </div>
  );
}

function Entry({
  release,
  number,
  isNewest,
}: {
  release: Release;
  number?: number;
  isNewest: boolean;
}) {
  const verdict = VERDICT[release.verdict];
  const bugs = release.bugsAfter ? plural(release.bugsAfter, "bug") : "No bugs";
  return (
    <li className="flex items-start gap-2.5 py-2.5">
      <span
        className="grid place-items-center w-5 h-5 rounded-full text-xs font-medium shrink-0"
        style={
          number
            ? { background: releaseColour(release), color: "var(--b-white)" }
            : undefined
        }
      >
        {number}
      </span>
      <div className="flex-1 min-w-0">
        <p
          className="text-sm font-medium break-words"
          style={{ color: "var(--b-pitch)" }}
        >
          {release.title}
        </p>
        <Muted className="block">
          {day(release.at)} · {beforeAndAfter(release)}
        </Muted>
        <Muted className="flex items-center gap-1 mt-0.5">
          <FaIcon name="bug" className="w-3 h-3" />
          {bugs} {isNewest ? "so far" : "before the next change"}
        </Muted>
        {release.titles.length > 1 && (
          <details
            className="text-xs mt-0.5"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <summary className="cursor-pointer">What was in it</summary>
            <ul className="list-disc pl-4 pt-1">
              {release.titles.map((title) => (
                <li key={title}>{title}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <Pill tone={verdict.tone}>{verdict.name}</Pill>
    </li>
  );
}
