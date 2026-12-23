import { useState } from "react";
import { HqDialog } from "../../components/HqDialog";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { type HqFile, titleOf } from "../types";
import { useFile } from "../useFiles";
import type { Saver } from "./saving";

/**
 * Two people changed the same file at the same time and only one version can be the
 * file. Whatever they choose, the other version is still there afterwards. Closing
 * this chooses nothing: it asks again after the next change.
 */
export function ConflictDialog({
  file,
  saver,
  onClose,
}: {
  file: HqFile;
  saver: Saver;
  onClose: () => void;
}) {
  const by = useFile(file.id)?.updatedBy;
  const people = useBolsterHqStore((s) => s.people);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const who = people.find((p) => p.id === by)?.name ?? "Someone else";

  const choose = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      onClose();
    } catch (err) {
      setProblem((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <HqDialog
      title={`${who} changed this file too`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="b-btn b-btn-secondary"
            disabled={busy}
            onClick={() => void choose(saver.putOnTop)}
          >
            Use my version
          </button>
          <button
            type="button"
            className="b-btn b-btn-bolster"
            disabled={busy}
            data-start-here
            onClick={() => void choose(saver.keepAsCopy)}
          >
            Use theirs, keep mine as a copy
          </button>
        </>
      }
    >
      <p className="text-sm">
        They saved {titleOf(file)} while you were changing it. Both versions are
        safe. Which one should the file be?
      </p>
      <p className="text-sm mt-2" style={{ color: "var(--b-pitch-600)" }}>
        If you use yours, theirs stays in the history. If you use theirs, yours
        becomes a new file beside it.
      </p>
      {problem && (
        <p
          role="alert"
          className="text-sm mt-3"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {problem}
        </p>
      )}
    </HqDialog>
  );
}
