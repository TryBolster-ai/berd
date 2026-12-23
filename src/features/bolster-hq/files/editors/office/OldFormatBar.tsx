import { useState } from "react";
import { useStore } from "zustand";
import { FaIcon } from "../../../components/FaIcon";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import type { HqFile } from "../../types";
import { fileActions } from "../../useFiles";
import { convertFile } from "./officeApi";
import type { OfficeSession } from "./session";

const NEW_NAME: Partial<Record<HqFile["kind"], string>> = {
  document: "Word document",
  sheet: "Excel workbook",
  slides: "PowerPoint file",
};

/** Above a file that can only be looked at because of its format. Editing makes a copy
    in the new one, and the old file stays as it is: not everything in it may have a
    place in the new format. */
export function OldFormatBar({
  file,
  isVersion,
  session,
}: {
  file: HqFile;
  isVersion: boolean;
  session: OfficeSession;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isOpen = useStore(session.view, (s) => s.phase === "open");
  const openFile = useBolsterHqStore((s) => s.openFile);

  const copy = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const made = await convertFile(file.id, await session.written());
      fileActions.put(made);
      openFile(made.id);
    } catch (err) {
      setProblem((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div
      className="shrink-0 flex items-center gap-3 px-4 py-2 text-sm"
      style={{
        background: "var(--b-cement-100)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <span className="flex-1 min-w-0" role={problem ? "alert" : undefined}>
        {problem ??
          `A .${file.ext} file can be read here. To edit it, make a copy as a new ${NEW_NAME[file.kind]}. This file stays as it is.`}
      </span>
      {!isVersion && !file.trashed && (
        <button
          type="button"
          className="b-btn b-btn-secondary shrink-0"
          disabled={busy || !isOpen}
          onClick={() => void copy()}
        >
          <FaIcon
            name={busy ? "refresh" : "copy"}
            spin={busy}
            className="w-3.5 h-3.5"
          />
          Edit a copy
        </button>
      )}
    </div>
  );
}
