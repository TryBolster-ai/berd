import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

/* Rows in columns where there is room, and one block per row with the names beside the
   values where there is not, such as on a phone or beside an open side panel. A <table>
   loses its meaning for screen readers when it is taken apart like that, so these are
   lists, and every value carries the name of its column.

   They go inside an element with `@container`. No dialog may open in there, because
   some browsers then keep it inside that box instead of over the whole page. */

export function ColumnNames({
  names,
  className,
}: {
  names: string[];
  /** The same grid-cols class as the rows below it. */
  className: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "hidden @4xl:grid gap-x-4 text-xs font-medium py-3",
        className,
      )}
      style={{ color: "var(--b-pitch-600)" }}
    >
      {names.map((name) => (
        <span key={name}>{name}</span>
      ))}
    </div>
  );
}

/** One value of a row. An empty one keeps its column, and takes no room in a block. */
export function Cell({
  name,
  children,
  className,
}: {
  name: string;
  children?: ReactNode;
  className?: string;
}) {
  if (!children) return <div className="hidden @4xl:block" />;
  return (
    <div className={cn("flex items-center gap-3 min-w-0", className)}>
      <span
        className="w-28 shrink-0 text-xs @4xl:sr-only"
        style={{ color: "var(--b-pitch-600)" }}
      >
        {name}
      </span>
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}
