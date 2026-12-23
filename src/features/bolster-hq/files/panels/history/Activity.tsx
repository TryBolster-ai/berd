import { Fragment, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import type { Database } from "../../database/store/snapshot";
import { useDatabase, useWorld } from "../../database/store/useDatabase";
import { canDo, type FileEvent, type HqFile } from "../../types";
import { useFiles } from "../../useFiles";
import { PanelNote } from "../PanelHeader";
import { Face, useNames } from "../people";
import { dayOf, exactly, timeOf } from "../when";
import type { CellChange, DatabaseWords } from "./databaseDeeds";
import { deedOf } from "./deeds";
import { GoBackDialog } from "./GoBackDialog";
import { PutBack } from "./PutBack";

/** What happened to the file besides what is written in it: who renamed, moved or shared
    it, and who changed which cell of a database or a row.

    In a database a line can give one change back, or all of the database as it was before
    it. On the page of a row only that one change: the rest is not about this row. */
export function Activity({
  file,
  events,
}: {
  file: HqFile;
  events: FileEvent[];
}) {
  const files = useFiles((s) => s.files);
  const { me, nameOf } = useNames();
  const databaseId = file.kind === "database" ? file.id : (file.parentId ?? "");
  const database = useDatabase(databaseId);
  const world = useWorld(databaseId);
  const [goBackTo, setGoBackTo] = useState<FileEvent | null>(null);
  const words: DatabaseWords | undefined =
    database && world
      ? {
          columns: [...database.props.columns, ...database.props.removed],
          names: world.names,
        }
      : undefined;
  const didOf = (event: FileEvent) =>
    deedOf(event, files, (id) => (id === me ? "you" : nameOf(id)), words);
  if (events.length === 0) return <PanelNote title="Nothing happened yet" />;
  // What is in the trash can be put back once it is out of there.
  const canGoBack = (event: FileEvent) => event.canGoBack && !file.trashed;
  const oldest = events.findLastIndex(canGoBack);
  return (
    <>
      {oldest >= 0 && (
        <p
          className="flex gap-2 px-4 pt-3 text-xs"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="history" className="mt-0.5 h-3 w-3 shrink-0" />
          Puts the whole database back to how it was before that change.
        </p>
      )}
      <ol className="space-y-3 px-4 py-3">
        {events.map((event, i) => {
          const day = dayOf(event.createdAt);
          const first =
            i === 0 || dayOf(events[i - 1].createdAt) !== day ? day : null;
          return (
            <Fragment key={event.id}>
              {oldest >= 0 && i === oldest + 1 && isOlder(events.slice(i)) && (
                <li
                  className="pt-2 text-xs"
                  style={{
                    borderTop: "1px solid var(--b-line-card)",
                    color: "var(--b-pitch-600)",
                  }}
                >
                  What is older can only be put back one by one.
                </li>
              )}
              <li>
                {first && <h3 className="b-eyebrow pt-1 pb-2">{first}</h3>}
                <div className="flex gap-2.5 text-sm">
                  <Face id={event.userId} size={24} />
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="break-words">
                      <span
                        className="font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {event.userId === me ? "You" : nameOf(event.userId)}
                      </span>{" "}
                      {didOf(event)}
                    </p>
                    <div className="mt-0.5 flex min-h-6 items-center gap-1">
                      <time
                        dateTime={event.createdAt}
                        title={exactly(event.createdAt)}
                        className="mr-auto text-xs"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {timeOf(event.createdAt)}
                      </time>
                      {event.kind === "cells" && database && (
                        <PutBackHere event={event} database={database} />
                      )}
                      {canGoBack(event) && (
                        <button
                          type="button"
                          className="b-tool"
                          title="Put everything back to before this"
                          aria-label={`Put everything back to before this, ${timeOf(event.createdAt)}`}
                          onClick={() => setGoBackTo(event)}
                        >
                          <FaIcon name="history" className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            </Fragment>
          );
        })}
      </ol>
      {goBackTo && (
        <GoBackDialog
          databaseId={databaseId}
          event={goBackTo}
          did={`${goBackTo.userId === me ? "you" : nameOf(goBackTo.userId)} ${didOf(goBackTo)}`}
          onClose={() => setGoBackTo(null)}
        />
      )}
    </>
  );
}

/** Whether there is something in the database among them. How the database itself was made
    and shared is always at the end, and is nothing to put back. */
const isOlder = (events: FileEvent[]) =>
  events.some((e) => e.title !== undefined || e.kind === "columns");

function PutBackHere({
  event,
  database,
}: {
  event: FileEvent;
  database: Database;
}) {
  const row = database.rows.find((r) => r.id === event.fileId);
  if (!row || !canDo(row, "editor")) return null;
  return (
    <PutBack
      databaseId={database.file.id}
      row={row}
      changes={event.detail.cells as CellChange[]}
      columns={database.props.columns}
    />
  );
}
