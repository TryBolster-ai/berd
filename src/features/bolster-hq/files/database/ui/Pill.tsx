import { cn } from "@/shared/lib/cn";
import type { Option } from "../model";
// The colours of pages, so that one blue is the same blue everywhere.
import "../../editors/page/features/inline/marks/marks.css";

/** A choice in its colour. A status has a dot in front, which tells it from a tag. */
export function Pill({
  option,
  className,
}: {
  option: Pick<Option, "name" | "color" | "group">;
  className?: string;
}) {
  return (
    <span
      className={cn("b-db-pill", className)}
      style={{ background: `var(--b-tint-${option.color}-bg)` }}
    >
      {option.group && (
        <span
          aria-hidden="true"
          className="b-db-dot"
          style={{ background: `var(--b-tint-${option.color})` }}
        />
      )}
      <span className="truncate">{option.name || "Untitled"}</span>
    </span>
  );
}
