import type { FileEvent } from "../../types";
import { useFiles } from "../../useFiles";
import { PanelNote } from "../PanelHeader";
import { Face, useNames } from "../people";
import { dayOf, exactly, timeOf } from "../when";
import { deedOf } from "./deeds";

/** What happened to the file besides edits: who renamed, moved or shared it. */
export function Activity({ events }: { events: FileEvent[] }) {
  const files = useFiles((s) => s.files);
  const { me, nameOf } = useNames();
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
              <p className="min-w-0 break-words pt-0.5">
                <span
                  className="font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {event.userId === me ? "You" : nameOf(event.userId)}
                </span>{" "}
                {deedOf(event, files, (id) => (id === me ? "you" : nameOf(id)))}
                <time
                  dateTime={event.createdAt}
                  title={exactly(event.createdAt)}
                  className="block text-xs mt-0.5"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {timeOf(event.createdAt)}
                </time>
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
