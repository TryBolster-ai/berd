import { useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { Muted } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import { Patch } from "@/features/bolster-hq/products/work/Patch";
import type { FileChange } from "@/shared/api/git";
import { fileKind } from "../side/fileKind";
import { Lines } from "./Lines";

/** So few files are open at once. With more, their names say more than their lines. */
const OPEN_AT_ONCE = 3;

interface Opens {
  /** Shows the file as a whole, by its path in the folder. Missing where nothing can. */
  onOpen?: (path: string) => void;
}

/** Changed files, each with its lines under its name. */
export function FileList({ files, onOpen }: { files: FileChange[] } & Opens) {
  return (
    <ul>
      {files.map((file) => (
        <File
          key={file.path}
          file={file}
          startsOpen={files.length <= OPEN_AT_ONCE}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
}

function File({
  file,
  startsOpen,
  onOpen,
}: { file: FileChange; startsOpen: boolean } & Opens) {
  const [open, setOpen] = useState(startsOpen);
  const cut = file.path.lastIndexOf("/") + 1;
  return (
    <li className="py-1 border-b border-(--b-line-card) last:border-0">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left text-xs"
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
        {/* Code is read by its lines here. A document or a picture says more as a whole. */}
        {onOpen && !file.isDeleted && fileKind(file.path) && (
          <Button
            aria-label={`Open ${file.path}`}
            onClick={() => onOpen(file.path)}
          >
            Open
          </Button>
        )}
      </div>
      {open && (
        <div className="pb-2">
          <Patch patch={file.patch} />
        </div>
      )}
    </li>
  );
}
