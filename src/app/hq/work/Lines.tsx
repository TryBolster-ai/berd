import type { FileChange } from "@/shared/api/git";
import { linesOf } from "../workFolder";

/** "+12 −3". Read out in words, because the signs alone say little. */
export function Lines({ files }: { files: FileChange[] }) {
  const { added, removed } = linesOf(files);
  return (
    <span
      role="img"
      aria-label={`${added} added, ${removed} removed`}
      className="tabular-nums whitespace-nowrap"
    >
      <span className="text-status-added">+{added}</span>{" "}
      <span className="text-status-deleted">−{removed}</span>
    </span>
  );
}
