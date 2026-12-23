import { useId } from "react";

/** Two or more views of the same panel. Arrow keys go from one to the next. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  children,
}: {
  label: string;
  tabs: { id: T; name: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  /** Something at the end of the line. */
  children?: React.ReactNode;
}) {
  const id = useId();
  const step = (e: React.KeyboardEvent, by: number) => {
    e.preventDefault();
    const at = tabs.findIndex((t) => t.id === value);
    const next = tabs[(at + by + tabs.length) % tabs.length];
    onChange(next.id);
    document.getElementById(`${id}-${next.id}`)?.focus();
  };
  return (
    <div
      className="flex items-center gap-1 px-3 shrink-0"
      style={{ borderBottom: "1px solid var(--b-line-card)" }}
    >
      <div role="tablist" aria-label={label} className="flex gap-1 mr-auto">
        {tabs.map((tab) => {
          const on = tab.id === value;
          return (
            <button
              key={tab.id}
              id={`${id}-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(tab.id)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") step(e, 1);
                if (e.key === "ArrowLeft") step(e, -1);
              }}
              className="px-2 pt-1.5 pb-2 -mb-px text-sm font-medium"
              style={{
                color: on ? "var(--b-pitch)" : "var(--b-pitch-600)",
                borderBottom: `2px solid ${on ? "var(--b-pitch)" : "transparent"}`,
              }}
            >
              {tab.name}
              {tab.count ? (
                <span
                  className="ml-1.5 text-xs font-normal"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {tab.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {children}
    </div>
  );
}
