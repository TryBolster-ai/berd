import type { ReactNode } from "react";
import { FaIcon } from "../../components/FaIcon";
import type { Point } from "../../lib/pointerDrag";
import { FileIcon } from "../FileIcon";
import { titleOf } from "../types";
import { useFiles } from "../useFiles";
import { useDrag } from "./drag";
import { nameThem } from "./names";

/** Beside the pointer while files are dragged: what they are, and where they would
    go. */
export function DragBadge() {
  const { files: dragged, point, over } = useDrag();
  const files = useFiles((s) => s.files);
  if (dragged.length === 0) return null;
  const target =
    over?.kind === "into"
      ? over.id
        ? titleOf(files[over.id] ?? { title: "" })
        : "All files"
      : null;
  return (
    <DragLabel
      point={point}
      icon={
        dragged.length === 1 ? (
          <FileIcon file={dragged[0]} />
        ) : (
          <FaIcon name="layers" className="w-4 h-4" />
        )
      }
      title={dragged.length === 1 ? titleOf(dragged[0]) : nameThem(dragged)}
      target={target}
    />
  );
}

/** What is dragged, beside the pointer. */
export function DragLabel({
  point,
  icon,
  title,
  target,
}: {
  point: Point;
  icon: ReactNode;
  title: string;
  /** What it would go into. */
  target?: string | null;
}) {
  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 z-[60] pointer-events-none b-card px-3 py-2 text-sm max-w-64"
      style={{
        transform: `translate(${point.x + 14}px, ${point.y + 10}px)`,
        boxShadow: "var(--b-shadow-md)",
      }}
    >
      <div
        className="flex items-center gap-2 font-medium"
        style={{ color: "var(--b-pitch)" }}
      >
        {icon}
        <span className="truncate">{title}</span>
      </div>
      {target && (
        <div
          className="text-xs truncate mt-0.5"
          style={{ color: "var(--b-pitch-600)" }}
        >
          Move to {target}
        </div>
      )}
    </div>
  );
}
