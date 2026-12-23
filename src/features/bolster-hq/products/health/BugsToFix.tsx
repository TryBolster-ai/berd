import type { ReactNode } from "react";
import { day, Empty, Muted, Pill, plural } from "../parts";
import type { Bug, Change } from "../types";
import { BugStatus } from "./BugStatus";
import { fixDay, openFor, whoItHits } from "./bugs";

/* Open bugs, in the order the server puts them in. The row only opens a bug. What can be
   done about it is in its details, next to the words it was reported with, so that nobody
   has a fix built from a title alone. */
export function BugsToFix({
  bugs,
  changes,
  openedId,
  onOpen,
  now,
}: {
  bugs: Bug[];
  changes: Change[];
  openedId: string | undefined;
  onOpen: (id: string) => void;
  now: Date;
}) {
  return (
    <section className="b-card overflow-hidden">
      <div className="px-4 pt-4 pb-3">
        <h2 className="b-h text-base flex items-center gap-2">
          To fix, in this order <Pill>{bugs.length}</Pill>
        </h2>
        <Muted className="block">
          Anything that stops people working comes first, then the bug that hits
          the most companies.
        </Muted>
      </div>
      {bugs.length ? (
        <div className="overflow-x-auto b-scroll">
          <table
            aria-label="Bugs to fix, in order"
            className="w-full min-w-[680px] text-sm"
          >
            <thead>
              <tr>
                <Head className="w-[40%]">Bug</Head>
                <Head>Who it hits</Head>
                <Head>First seen</Head>
                <Head>Fix by</Head>
                <Head>Status</Head>
              </tr>
            </thead>
            <tbody>
              {bugs.map((bug, i) => (
                <tr
                  key={bug.id}
                  style={{
                    borderTop: "1px solid var(--b-line-card)",
                    background:
                      bug.id === openedId ? "var(--b-blueprint-50)" : undefined,
                  }}
                >
                  <th scope="row" className="relative text-left px-4 py-2.5">
                    <div className="flex items-start gap-2.5 font-normal">
                      <span
                        className="w-4 shrink-0 tabular-nums"
                        style={{ color: "var(--b-pitch-600)" }}
                      >
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpen(bug.id)}
                          aria-current={bug.id === openedId}
                          // All of the cell opens it, not only the words.
                          className="text-left font-medium break-words after:absolute after:inset-0"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {bug.title}
                        </button>
                        <Muted className="block break-words">
                          {[
                            bug.page,
                            bug.stopsWork && "Stops people working",
                            bug.first && "Put first",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </Muted>
                      </div>
                    </div>
                  </th>
                  <Cell
                    note={
                      bug.nextOnly
                        ? "Next version only"
                        : plural(bug.reports, "report")
                    }
                  >
                    <span className="font-medium">{whoItHits(bug)}</span>
                  </Cell>
                  <Cell
                    note={bug.nextOnly ? "Not live yet" : openFor(bug, now)}
                  >
                    {day(bug.reportedAt)}
                  </Cell>
                  <Cell>
                    {bug.fixBy ? fixDay(bug, now) : <Muted>No day yet</Muted>}
                  </Cell>
                  <Cell>
                    <BugStatus bug={bug} changes={changes} />
                  </Cell>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="px-4 pb-4">
          <Empty>
            No open bugs. When someone reports one, it gets its place in this
            list.
          </Empty>
        </div>
      )}
    </section>
  );
}

function Head({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={`text-left text-xs font-medium px-4 py-2.5 ${className}`}
      style={{
        color: "var(--b-pitch-600)",
        borderTop: "1px solid var(--b-line-card)",
      }}
    >
      {children}
    </th>
  );
}

function Cell({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <td
      className="px-4 py-2.5 whitespace-nowrap"
      style={{ color: "var(--b-pitch)" }}
    >
      {children}
      {note && <Muted className="block">{note}</Muted>}
    </td>
  );
}
