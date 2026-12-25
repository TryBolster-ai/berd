import type { ReactNode } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";

/** One line above a page: something the person should know about it, and the way on. The page
    stays in use under it.
    @param isWrong something that the person did has failed, so it is read out at once */
export function PageLine({
  isWrong = false,
  action,
  onClose,
  children,
}: {
  isWrong?: boolean;
  action?: ReactNode;
  /** Missing where the line goes away by itself. */
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <div
      role={isWrong ? "alert" : "status"}
      className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-3 pr-2 py-1.5 text-xs"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
        color: "var(--b-pitch)",
      }}
    >
      <FaIcon
        name={isWrong ? "warning" : "info"}
        className="w-3.5 h-3.5 shrink-0"
      />
      <p className="flex-1 min-w-24 leading-4">{children}</p>
      <div className="flex items-center gap-1 empty:hidden">
        {action}
        {onClose && (
          <button
            type="button"
            aria-label="Close this line"
            onClick={onClose}
            className="b-icon-btn b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="x" className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
