import { useId, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { downloadFile } from "../../download";
import type { HqFile } from "../../types";

/** Instead of a file with a password, until somebody gives the right one. */
export function AskPassword({
  file,
  problem,
  onGive,
}: {
  file: HqFile;
  /** What was wrong with the last one. */
  problem: string | null;
  onGive: (password: string) => void;
}) {
  const [password, setPassword] = useState("");
  const [notDone, setNotDone] = useState<string | null>(null);
  const field = useId();
  const says = notDone ?? problem;
  return (
    <form
      className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (password) onGive(password);
      }}
    >
      <p className="b-h text-lg">This file has a password</p>
      <label
        htmlFor={field}
        className="max-w-md"
        style={{ color: "var(--b-pitch-600)" }}
      >
        Type it to open the file. HQ does not keep it.
      </label>
      <input
        id={field}
        type="password"
        // It belongs to this file and not to HQ, so a browser should not offer to save it.
        autoComplete="off"
        // biome-ignore lint/a11y/noAutofocus: there is nothing else to do here
        autoFocus
        className="b-input w-full max-w-64 px-2.5 py-1.5"
        value={password}
        aria-invalid={Boolean(problem)}
        aria-describedby={says ? `${field}-says` : undefined}
        onChange={(e) => setPassword(e.target.value)}
      />
      {says && (
        <p id={`${field}-says`} role="alert" style={{ color: "var(--b-red)" }}>
          {says}
        </p>
      )}
      <div className="flex gap-2 pt-1">
        <button
          type="submit"
          className="b-btn b-btn-primary"
          disabled={!password}
        >
          Open
        </button>
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={() => {
            setNotDone(null);
            downloadFile(file).catch((err: Error) => setNotDone(err.message));
          }}
        >
          <FaIcon name="download" className="w-4 h-4" />
          Download
        </button>
      </div>
    </form>
  );
}
