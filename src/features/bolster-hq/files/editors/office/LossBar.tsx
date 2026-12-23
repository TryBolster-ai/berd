import { useState } from "react";
import { useStore } from "zustand";
import type { OfficeSession } from "./session";

const inWords = new Intl.ListFormat("en", { type: "conjunction" });

/** Above a file that has something the editors cannot keep, for whoever can change it.
    It is there from the start, so before the first change. Nothing is stopped: most
    people never miss what is lost, and an upload stays in the history as it came. */
export function LossBar({ session }: { session: OfficeSession }) {
  const { losses, phase, isLocked } = useStore(session.view);
  const [isSeen, setSeen] = useState(false);
  if (isSeen || losses.length === 0 || phase !== "open") return null;
  if (!session.isLive || session.readOnly || isLocked) return null;
  return (
    <div
      role="status"
      className="shrink-0 flex items-center gap-3 px-4 py-2 text-sm"
      style={{
        background: "var(--b-orange-100)",
        color: "var(--b-orange-900)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <span className="flex-1 min-w-0">
        When you change this file here, it loses its {inWords.format(losses)}.
        The file as it was stays in the history.
      </span>
      <button
        type="button"
        className="b-btn b-btn-secondary shrink-0"
        onClick={() => setSeen(true)}
      >
        OK
      </button>
    </div>
  );
}
