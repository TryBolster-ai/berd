import { type ReactNode, useId, useState } from "react";
import { FaIcon } from "../FaIcon";

const STORAGE_KEY = "bolster-hq:sidebar-sections";

function readOpenSections(): Record<string, boolean> {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

interface SidebarSectionProps {
  id: string;
  title: string;
  defaultOpen?: boolean;
  /** Button beside the title. It stays reachable while the section is closed. */
  action?: ReactNode;
  children: ReactNode;
}

/* A titled sidebar group that folds away. The choice is remembered per device
   and is not synced, because how someone arranges their own sidebar is not
   workspace data. */
export function SidebarSection({
  id,
  title,
  defaultOpen = true,
  action,
  children,
}: SidebarSectionProps) {
  const contentId = useId();
  const [open, setOpen] = useState(() => readOpenSections()[id] ?? defaultOpen);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...readOpenSections(), [id]: next }),
      );
    } catch {
      // Storage can be blocked; the section still folds for this visit.
    }
  };

  return (
    <div className="space-y-0.5">
      <div className="pr-2.5 flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={contentId}
          className="group flex-1 min-w-0 flex items-center gap-1.5 px-2.5 py-1 rounded-(--b-radius) text-left"
        >
          <span className="b-nav-heading truncate">{title}</span>
          <FaIcon
            name="chevronDown"
            className={`w-3 h-3 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`}
            style={{ color: "var(--b-pitch-500)" }}
          />
        </button>
        {action}
      </div>
      <div id={contentId} hidden={!open} className="space-y-0.5">
        {open && children}
      </div>
    </div>
  );
}
