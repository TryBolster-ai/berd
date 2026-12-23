import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import { FileIcon } from "../../FileIcon";
import { Face } from "../../panels/people";
import type { Names } from "../model";
import { useFile } from "../../useFiles";

/* The small things that values are made of. */

export function Tick({ on }: { on: boolean }) {
  return (
    <span className={cn("b-db-tick", on && "is-on")}>
      {on && <FaIcon name="check" className="h-2.5 w-2.5" />}
    </span>
  );
}

export function Person({ id, names }: { id: string; names: Names }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Face id={id} size={20} />
      <span className="truncate">{names.person(id)}</span>
    </span>
  );
}

/** A file or a row of another database. One without a name is gone, or not shared with
    whoever looks, and nobody is told which. */
export function Linked({ id, names }: { id: string; names: Names }) {
  const file = useFile(id);
  return (
    <span className="b-db-linked">
      {file && <FileIcon file={file} className="h-3.5 w-3.5 text-[13px]" />}
      <span className="truncate">{names.file(id) || "Not available"}</span>
    </span>
  );
}
