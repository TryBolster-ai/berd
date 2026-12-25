import { useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { Muted } from "@/features/bolster-hq/products/parts";
import { Patch } from "@/features/bolster-hq/products/work/Patch";
import type { FileChange } from "@/shared/api/git";
import { Lines } from "./Lines";

/** So few files are open at once. With more, their names say more than their lines. */
const OPEN_AT_ONCE = 3;

/** Changed files, each with its lines under its name. */
export function FileList({ files }: { files: FileChange[] }) {
  return (
    <ul>
      {files.map((file) => (
        <File
          key={file.path}
          file={file}
          startsOpen={files.length <= OPEN_AT_ONCE}
        />
      ))}
    </ul>
  );
}

function File({ file, startsOpen }: { file: FileChange; startsOpen: boolean }) {
  const [open, setOpen] = useState(startsOpen);
  const cut = file.path.lastIndexOf("/") + 1;
  return (
    <li className="py-1 border-b border-(--b-line-card) last:border-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 py-1.5 text-left text-xs"
      >
        <FaIcon
          name={open ? "chevronDown" : "chevronRight"}
          className="w-2.5 h-2.5 shrink-0"
        />
        <span className="flex-1 min-w-0 break-all">
          <Muted>{file.path.slice(0, cut)}</Muted>
          <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
            {file.path.slice(cut)}
          </span>
        </span>
        <Lines files={[file]} />
      </button>
      {open && (
        <div className="pb-2">
          <Patch patch={file.patch} />
        </div>
      )}
    </li>
  );
}
