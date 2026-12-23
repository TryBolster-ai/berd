import { type ReactNode, useCallback, useState } from "react";
import { showPicture } from "../../editors/page/features/inline/common/pictures";
import { FileIcon } from "../../FileIcon";
import { titleOf } from "../../types";
import { useFile } from "../../useFiles";
import type { ChangedBlock } from "./pageDiff";

/* Blocks that are one thing and not text, as an earlier version shows them. */

export function Picture({ block }: { block: ChangedBlock }) {
  const src = String(block.attrs.src ?? "");
  const [missing, setMissing] = useState(!src);
  const show = useCallback(
    (img: HTMLImageElement | null) =>
      img
        ? showPicture(img, src, { onFail: () => setMissing(true) })
        : undefined,
    [src],
  );
  if (missing) return <Card>Picture that is no longer there</Card>;
  return (
    <img
      ref={show}
      alt={String(block.attrs.alt ?? "")}
      className="max-w-full max-h-96 rounded-(--b-radius)"
      style={{ opacity: block.change === "removed" ? 0.45 : 1 }}
    />
  );
}

/** Never the title of one they may not open. */
export function LinkedFile({ id }: { id: string }) {
  const file = useFile(id);
  if (!file) return <Card>A file you cannot open</Card>;
  return (
    <Card>
      <FileIcon file={file} />
      <span className="truncate">{titleOf(file)}</span>
    </Card>
  );
}

/** Says what is there in words. Nothing of another site loads in an old version. */
export function Card({ children }: { children: ReactNode }) {
  return (
    <p
      className="flex items-center gap-2 w-fit max-w-full truncate px-2.5 py-1.5 text-sm rounded-(--b-radius-control)"
      style={{
        border: "1px solid var(--b-line-card)",
        color: "var(--b-pitch-600)",
      }}
    >
      {children}
    </p>
  );
}
