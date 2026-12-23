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
}: {
  file: HqFile;
  problem: string | null;
  /** Left out when trying again cannot help. */
  onRetry?: () => void;
}) {
  const [notDownloaded, setNotDownloaded] = useState<string | null>(null);
  const download = () => {
    setNotDownloaded(null);
    downloadFile(file).catch((err: Error) => setNotDownloaded(err.message));
  };
  return (
    <div
      role="alert"
      className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center text-sm"
    >
      <p className="b-h text-lg">This file could not be opened</p>
      <p className="max-w-md" style={{ color: "var(--b-pitch-600)" }}>
        {notDownloaded ?? problem}
      </p>
      <div className="flex gap-2 pt-1">
        {onRetry && (
          <button
            type="button"
            className="b-btn b-btn-secondary"
            onClick={onRetry}
          >
            Try again
          </button>
        )}
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={download}
        >
          <FaIcon name="download" className="w-4 h-4" />
          Download
        </button>
      </div>
    </div>
  );
}
