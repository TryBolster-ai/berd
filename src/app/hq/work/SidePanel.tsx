import type { ReactNode } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";

/** Beside the conversation, so that both can be read at once. Where there is no room for
    that it lies over it. */
export const SIDE_PANEL_WIDTH = 440;

export function SidePanel({
  title,
  end,
  onClose,
  children,
}: {
  title: string;
  end?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={title}
      className="shrink-0 h-full flex flex-col max-lg:absolute max-lg:right-0 max-lg:z-20"
      style={{
        width: `min(${SIDE_PANEL_WIDTH}px, 100%)`,
        background: "var(--b-white)",
        borderLeft: "1px solid var(--b-line-card)",
      }}
    >
      <div className="flex items-center gap-2 pl-4 pr-2 h-11 shrink-0">
        <h3 className="b-h text-base flex-1 truncate">{title}</h3>
        {end}
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title.toLowerCase()}`}
          className="b-icon-btn b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="x" className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto b-scroll px-4 pb-4">
        {children}
      </div>
    </aside>
  );
}
