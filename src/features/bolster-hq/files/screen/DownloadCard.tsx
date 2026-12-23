import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { downloadFile } from "../download";
import { FileIcon } from "../FileIcon";
import { KIND_LOOKS, sizeText } from "../kinds";
import { type HqFile, titleOf } from "../types";

/** Why there is a card instead of the file. */
const REASONS = {
  broken: "HQ could not open this file. Its history still has every version.",
  notLoaded:
    "HQ could not load what opens this file. Check your connection, then reload.",
};

/** For a file HQ has no editor for, or that its editor could not open. */
export function DownloadCard({
  file,
  reason,
}: {
  file: HqFile;
  reason?: keyof typeof REASONS;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="h-full grid place-items-center p-6">
      <div className="b-card p-8 text-center space-y-4 max-w-sm">
        <FileIcon file={file} className="w-10 h-10 text-4xl" />
        <div className="space-y-1">
          <h1 className="b-h text-xl break-words">{titleOf(file)}</h1>
          <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
            {reason
              ? REASONS[reason]
              : `${file.ext ? file.ext.toUpperCase() : KIND_LOOKS[file.kind].name} · ${sizeText(file.size)}`}
          </p>
        </div>
        <div className="flex justify-center gap-2">
          {reason === "notLoaded" && (
            <button
              type="button"
              className="b-btn b-btn-bolster"
              onClick={() => window.location.reload()}
            >
              Reload HQ
            </button>
          )}
          <button
            type="button"
            className={`b-btn ${reason === "notLoaded" ? "b-btn-secondary" : "b-btn-bolster"}`}
            onClick={() =>
              downloadFile(file).catch((err: Error) => setProblem(err.message))
            }
          >
            <FaIcon name="download" className="w-4 h-4" />
            Download
          </button>
        </div>
        {problem && (
          <p
            role="alert"
            className="text-sm"
            style={{ color: "var(--b-danger-ink)" }}
          >
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}
