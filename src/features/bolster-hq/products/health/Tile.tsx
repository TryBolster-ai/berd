import type { ReactNode } from "react";
import { Muted } from "../parts";

/** One KPI card: muted label, tabular figure, and optional comparison pill or note. */
export function Tile({
  value,
  label,
  note,
  end,
}: {
  value: string;
  label: string;
  note?: string;
  end?: ReactNode;
}) {
  return (
    <div
      className="rounded-(--b-radius-card) px-4 py-3.5 flex flex-col gap-1 min-w-0"
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <Muted className="truncate">{label}</Muted>
      <div className="flex items-baseline justify-between gap-2 min-w-0">
        <p className="b-h text-[22px] leading-tight tabular-nums truncate">
          {value}
        </p>
        {end && <span className="shrink-0">{end}</span>}
      </div>
      {note && <Muted className="block truncate">{note}</Muted>}
    </div>
  );
}
