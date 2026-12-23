import { FaIcon } from "../components/FaIcon";
import { KIND_LOOKS } from "./kinds";
import type { HqFile } from "./types";
import { OwnIcon } from "./ui/OwnIcon";

/** The icon someone gave a file, or else that of its kind. */
export function FileIcon({
  file,
  className = "w-4 h-4",
}: {
  file: Pick<HqFile, "kind" | "icon">;
  className?: string;
}) {
  if (file.icon)
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center leading-none ${className}`}
      >
        <OwnIcon icon={file.icon} />
      </span>
    );
  const { icon, color } = KIND_LOOKS[file.kind];
  return (
    <FaIcon name={icon} className={`shrink-0 ${className}`} style={{ color }} />
  );
}
