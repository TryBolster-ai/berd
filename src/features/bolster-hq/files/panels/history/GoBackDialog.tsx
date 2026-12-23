import { useCallback, useEffect, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { HqDialog } from "../../../components/HqDialog";
import type { GoingBack } from "../../database/api";
import { databaseActions } from "../../database/store/actions";
import { askBefore } from "../../database/store/send";
import { tell } from "../../drive/tell";
import type { FileEvent } from "../../types";
import { momentOf } from "../when";
import { changesSaid, countsOf, howMuch, staysSaid } from "./goBackWords";

/**
 * Puts all of a database back to before one entry of its history. It says first what
 * that changes and what cannot go back. When someone changes the database while this is
 * read, nothing happens and it says what would change now.
 */
export function GoBackDialog({
  databaseId,
  event,
  did,
  onClose,
}: {
  databaseId: string;
  event: FileEvent;
  /** What happened there, as a sentence. */
  did: string;
  onClose: () => void;
}) {
  const [going, setGoing] = useState<GoingBack | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const look = useCallback(async () => {
    setProblem(null);
    try {
      setGoing(await askBefore(databaseId, event.id));
    } catch (err) {
      setGoing(null);
      setProblem((err as Error).message);
    }
  }, [databaseId, event.id]);
  useEffect(() => {
    void look();
  }, [look]);

  const putBack = async () => {
    if (!going) return;
    setBusy(true);
    const undo = await databaseActions.putBack(databaseId, {
      eventId: event.id,
      state: going.state,
    });
    if (undo) {
      tell(`Back to how it was ${momentOf(event.createdAt)}`, {
        action: { label: "Undo", onClick: undo },
      });
      onClose();
      return;
    }
    // Why it did not is on screen already.
    await look();
    setBusy(false);
  };

  return (
    <HqDialog
      title="Put everything back"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="b-btn b-btn-secondary"
            // The other one cannot have the focus before it knows what it would do.
            data-start-here
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="b-btn b-btn-bolster disabled:opacity-45"
            disabled={busy || !going || going.isEmpty}
            onClick={() => void putBack()}
          >
            {busy ? "Putting back…" : "Put everything back"}
          </button>
        </>
      }
    >
      <p
        className="text-sm break-words"
        style={{ color: "var(--b-pitch-600)" }}
      >
        To how it was {momentOf(event.createdAt)}, before {did}.
      </p>
      {problem ? (
        <div role="alert" className="mt-4 space-y-3 text-sm">
          <p style={{ color: "var(--b-danger-ink)" }}>{problem}</p>
          <button
            type="button"
            className="b-btn b-btn-secondary"
            onClick={() => void look()}
          >
            Try again
          </button>
        </div>
      ) : going ? (
        <Going going={going} />
      ) : (
        <p role="status" className="py-8 text-center">
          <FaIcon
            name="refresh"
            spin
            className="h-4 w-4"
            style={{ color: "var(--b-pitch-500)" }}
          />
          <span className="sr-only">Looking at what would change</span>
        </p>
      )}
    </HqDialog>
  );
}

function Going({ going }: { going: GoingBack }) {
  const stays = staysSaid(going);
  return (
    <div className="mt-4 space-y-4 text-sm" role="status">
      {going.isEmpty ? (
        <p className="font-medium">
          There is nothing to put back. Everything is as it was then.
        </p>
      ) : (
        <section>
          <h3 className="font-medium">
            This changes {howMuch(countsOf(going))}
          </h3>
          <ul className="mt-1.5 space-y-1.5">
            {changesSaid(going).map(({ text, names }) => (
              <li key={text} className="flex gap-2.5">
                <Dot />
                <span className="min-w-0 break-words">
                  {text}
                  {names && (
                    <span
                      className="block"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {names}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {stays.length > 0 && (
        <section
          className="rounded-(--b-radius) px-3 py-2.5"
          style={{
            background: "var(--b-orange-100)",
            color: "var(--b-orange-900)",
          }}
        >
          <h3 className="font-medium">What does not go back</h3>
          <ul className="mt-1 space-y-1">
            {stays.map((text) => (
              <li key={text} className="break-words">
                {text}.
              </li>
            ))}
          </ul>
        </section>
      )}
      {!going.isEmpty && (
        <p style={{ color: "var(--b-pitch-600)" }}>
          What is written in the pages of rows stays as it is, and so does who
          can open them. This is one more entry in the history, so you can go
          back to before it too.
        </p>
      )}
    </div>
  );
}

const Dot = () => (
  <span
    aria-hidden="true"
    className="mt-[0.5em] h-1 w-1 shrink-0 rounded-full"
    style={{ background: "var(--b-pitch-400)" }}
  />
);
