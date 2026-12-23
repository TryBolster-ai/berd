import type { ReactNode } from "react";
import { FaIcon } from "../../components/FaIcon";
import { openFileActions } from "../screen/useOpenFile";

/** The top of a panel beside a file: what it is and how to close it. */
export function PanelHeader({
  title,
  children,
}: {
  title: string;
  /** Buttons between the title and Close. */
  children?: ReactNode;
}) {
  return (
    <header className="flex items-center gap-1 pl-4 pr-2 pt-3 pb-2 shrink-0">
      <h2 className="b-h text-base mr-auto truncate">{title}</h2>
      {children}
      <button
        type="button"
        onClick={() => openFileActions.setPanel(null)}
        aria-label={`Close ${title.toLowerCase()}`}
        title="Close"
        className="p-1.5 rounded-(--b-radius) b-hover-btn"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="x" className="w-4 h-4" />
      </button>
    </header>
  );
}

/** Says why a panel is empty. */
export function PanelNote({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="px-6 py-10 text-center space-y-1">
      <p className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
        {title}
      </p>
      {children && (
        <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
          {children}
        </p>
      )}
    </div>
  );
}
