import { useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { downloadFile } from "../../download";
import type { HqFile } from "../../types";

/** Instead of a file the editors could not open. It is safe where it is, so it can
    still be downloaded and opened with something else. */
export function NotOpened({
  file,
  problem,
  onRetry,
  onGoBack,
}: {
  file: HqFile;
  problem: string | null;
  /** Left out when trying again cannot help. */
  onRetry?: () => void;
  /** Opens the file as it was stored last, when what was typed since is what cannot be
      opened. */
  onGoBack?: () => Promise<void>;
}) {
  const [notDone, setNotDone] = useState<string | null>(null);
  /** Going back takes some seconds when others are in the file: what they just did is
      stored first. */
  const [isBusy, setBusy] = useState(false);
  const attempt = (work: () => Promise<unknown>) => () => {
    setNotDone(null);
    setBusy(true);
    work()
      .catch((err: Error) => setNotDone(err.message))
      .finally(() => setBusy(false));
  };
  return (
    <div
      role="alert"
      className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center text-sm"
    >
      <p className="b-h text-lg">This file could not be opened</p>
      <p className="max-w-md" style={{ color: "var(--b-pitch-600)" }}>
        {notDone ?? problem}
      </p>
      {onGoBack && (
        <p className="max-w-md" style={{ color: "var(--b-pitch-600)" }}>
          The last saved version may still open. Changes from the last seconds
          before the problem are not in it.
        </p>
      )}
      <div className="flex gap-2 pt-1">
        {onRetry && (
          <button
            type="button"
            className="b-btn b-btn-secondary"
            disabled={isBusy}
            onClick={onRetry}
          >
            Try again
          </button>
        )}
        {onGoBack && (
          <button
            type="button"
            className="b-btn b-btn-secondary"
            disabled={isBusy}
            onClick={attempt(onGoBack)}
          >
            {isBusy ? "One moment…" : "Open the last saved version"}
          </button>
        )}
        <button
          type="button"
          className="b-btn b-btn-secondary"
          disabled={isBusy}
          onClick={attempt(() => downloadFile(file))}
        >
          <FaIcon name="download" className="w-4 h-4" />
          Download
        </button>
      </div>
    </div>
  );
}
