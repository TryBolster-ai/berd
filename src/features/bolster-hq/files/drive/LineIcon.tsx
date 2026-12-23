import { FileIcon } from "../FileIcon";
import type { HqFile } from "../types";

/** A file's icon at the start of a line of a list. Always as wide, so that the names
    below each other line up: an emoji is narrower than a drawn icon. */
export function LineIcon({
  file,
  large = false,
}: {
  file: Pick<HqFile, "kind" | "icon">;
  large?: boolean;
}) {
  return (
    <span
      className={`shrink-0 grid place-items-center ${large ? "w-6" : "w-[18px]"}`}
    >
      <FileIcon file={file} className={large ? "w-5 h-5 text-lg" : "w-4 h-4"} />
    </span>
  );
}
