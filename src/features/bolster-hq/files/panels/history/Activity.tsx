import { useDatabase, useWorld } from "../../database/store/useDatabase";
import type { Database } from "../../database/store/snapshot";
import { canDo, type FileEvent, type HqFile } from "../../types";
import { useFiles } from "../../useFiles";
import { PanelNote } from "../PanelHeader";
import { Face, useNames } from "../people";
import { dayOf, exactly, timeOf } from "../when";
import type { CellChange, DatabaseWords } from "./databaseDeeds";
import { deedOf } from "./deeds";
import { PutBack } from "./PutBack";

/** What happened to the file besides what is written in it: who renamed, moved or shared
    it, and who changed which cell of a database or a row. */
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
  const words: DatabaseWords | undefined =
    database && world
      ? {
          columns: [...database.props.columns, ...database.props.removed],
          names: world.names,
        }
      : undefined;
  if (events.length === 0) return <PanelNote title="Nothing happened yet" />;
  return (
    <ol className="px-4 py-3 space-y-3">
      {events.map((event, i) => {
        const day = dayOf(event.createdAt);
        const first =
          i === 0 || dayOf(events[i - 1].createdAt) !== day ? day : null;
        return (
          <li key={event.id}>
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
                  {deedOf(
                    event,
                    files,
                    (id) => (id === me ? "you" : nameOf(id)),
                    words,
                  )}
                </p>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <time
                    dateTime={event.createdAt}
                    title={exactly(event.createdAt)}
                    className="text-xs"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    {timeOf(event.createdAt)}
                  </time>
                  {event.kind === "cells" && database && (
                    <PutBackHere event={event} database={database} />
                  )}
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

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
