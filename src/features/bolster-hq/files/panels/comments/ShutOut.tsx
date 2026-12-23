import { useState } from "react";
import { fileApi } from "../../api";
import { canDo, type HqFile, type ShareChange } from "../../types";
import { listOf, useNames } from "../people";
import { useShutOut } from "./naming";

/** Says when a named person cannot open the file, and lets its owner change that
    here. They are never told about a file they cannot open. */
export function ShutOut({ file, text }: { file: HqFile; text: string }) {
  const { nameOf } = useNames();
  const { shutOut, letIn } = useShutOut(file, text);
  const [problem, setProblem] = useState<string | null>(null);
  if (shutOut.length === 0) return null;
  const share = () => {
    const people = Object.fromEntries(shutOut.map((id) => [id, "commenter"]));
    fileApi.share(file.id, { people } as ShareChange).then(
      () => letIn(shutOut),
      (err: Error) => setProblem(err.message),
    );
  };
  return (
    <div
      role="status"
      className="px-3 py-2 text-xs space-y-1.5 rounded-(--b-radius-control)"
      style={{
        background: "var(--b-orange-100)",
        color: "var(--b-orange-900)",
      }}
    >
      <p>
        {problem ??
          `${listOf(shutOut.map(nameOf))} cannot open this file and will not hear about this.`}
      </p>
      {canDo(file, "owner") && (
        <button type="button" className="b-btn b-btn-secondary" onClick={share}>
          Let {shutOut.length === 1 ? "them" : "them all"} comment on it
        </button>
      )}
    </div>
  );
}
