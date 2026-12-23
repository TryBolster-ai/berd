import { FaIcon } from "../../../components/FaIcon";
import { openFileActions } from "../../screen/useOpenFile";
import type { FileVersion } from "../../types";
import { listOf, useNames } from "../people";
import { versionName } from "./versionList";

/** Says that the file on screen is not the file as it is now, and how to get back
    there or bring this one back. */
export function VersionBar({
  version,
  isNow,
  restoring,
  onRestore,
}: {
  version: FileVersion;
  /** It is the newest one, so there is nothing to bring back. */
  isNow: boolean;
  restoring: boolean;
  /** Left out for a file in the trash, which cannot be changed. */
  onRestore?: () => void;
}) {
  const { nameOf } = useNames();
  return (
    <div
      role="status"
      className="shrink-0 px-4 py-3 space-y-2.5"
      style={{
        background: "var(--b-blueprint-50)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <div>
        <p className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
          {isNow ? "The newest version" : `From ${versionName(version)}`}
        </p>
        <p className="text-xs mt-0.5" style={{ color: "var(--b-pitch-600)" }}>
          {isNow
            ? `With what ${listOf(version.authors.map(nameOf))} changed`
            : "Bringing it back keeps everything after it in the history"}
        </p>
      </div>
      <div className="flex gap-2">
        {!isNow && onRestore && (
          <button
            type="button"
            className="b-btn b-btn-bolster"
            disabled={restoring}
            onClick={onRestore}
          >
            {restoring && (
              <FaIcon name="refresh" spin className="w-3.5 h-3.5" />
            )}
            Restore this version
          </button>
        )}
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={() => openFileActions.showVersion(null)}
        >
          Back to now
        </button>
      </div>
    </div>
  );
}
