import { useState } from "react";
import { useStore } from "zustand";
import { FaIcon } from "../../../components/FaIcon";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import type { HqFile } from "../../types";
import { fileActions } from "../../useFiles";
import { convertFile } from "./officeApi";
import { isOldFormat, type OfficeSession } from "./session";

const NEW_NAME: Partial<Record<HqFile["kind"], string>> = {
  document: "Word document",
  sheet: "Excel workbook",
  slides: "PowerPoint file",
};

/** The converter reads these, but leaves out the charts of at least .ppt files without a
    word. Somebody who reads or copies one has to know. */
const MAY_LACK = new Set(["doc", "xls", "ppt"]);
const inWords = new Intl.ListFormat("en", { type: "conjunction" });

/** Above a file that can only be looked at, because of its format or because it has a
    password. Editing makes a copy in the new format and without a password, and the first
    file stays as it is: not everything in it may have a place in the copy. */
export function CopyBar({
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
  const { phase, isLocked, losses } = useStore(session.view);
  const openFile = useBolsterHqStore((s) => s.openFile);

  // There while it opens as well, so that nothing moves then. Not above a file that cannot
  // be shown: it said "You can read this here" over "This file could not be opened".
  const isOpen = phase === "open";
  const isThere = isOldFormat(file)
    ? isOpen || phase === "opening"
    : isLocked && isOpen;
  if (!isThere) return null;
  const lack = MAY_LACK.has(file.ext) ? ", but charts may be missing" : "";
  const canRead = isLocked
    ? `This file has a password, so you can only read it here${lack}.`
    : `You can read .${file.ext} files here${lack}.`;
  const copy = isLocked
    ? `${NEW_NAME[file.kind]} without a password`
    : NEW_NAME[file.kind];
  const mayEdit = !isVersion && !file.trashed;
  const edit = async () => {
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
          (mayEdit
            ? `${canRead} Edit makes a new ${copy} beside this file, which stays as it is.${losses.length > 0 ? ` The new one will not have its ${inWords.format(losses)}.` : ""}`
            : canRead)}
      </span>
      {mayEdit && (
        <button
          type="button"
          className="b-btn b-btn-secondary shrink-0"
          disabled={busy || !isOpen}
          onClick={() => void edit()}
        >
          <FaIcon
            name={busy ? "refresh" : "pencil"}
            spin={busy}
            className="w-3.5 h-3.5"
          />
          Edit
        </button>
      )}
    </div>
  );
}
