import { useEffect, useRef } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../components/FaIcon";
import type { Suggested, SuggestionList } from "./editor";

const ICONS = { person: "user", agent: "sparkles", channel: "hash" } as const;

/* The list that opens while typing @, # or a colon. The text box keeps the focus
   and the keys, and points at the chosen line for screen readers. */
export function SuggestionMenu({
  id,
  list,
  active,
  onHover,
  below,
}: {
  id: string;
  list: SuggestionList;
  active: number;
  onHover: (index: number) => void;
  below: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current
      ?.querySelector(`[id="${id}-${active}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [id, active]);

  return (
    <div
      ref={root}
      className={cn(
        "absolute left-0 right-0 max-w-md z-30 b-card p-1.5 max-h-72 overflow-y-auto b-scroll",
        below ? "top-full mt-1.5" : "bottom-full mb-1.5",
      )}
      style={{ boxShadow: "var(--b-shadow-md)" }}
    >
      <div className="b-eyebrow px-2 py-1">{list.title}</div>
      <div id={id} role="listbox" aria-label={list.title}>
        {list.items.map((item, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the text box has the keys
          // biome-ignore lint/a11y/useFocusableInteractive: the text box has the focus
          <div
            key={item.key}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === active}
            onMouseMove={() => i !== active && onHover(i)}
            // Before the click, or the text box would lose the focus.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => list.pick(item)}
            className="b-suggestion"
          >
            <SuggestedIcon icon={item.icon} />
            <span className="font-medium shrink-0 max-w-[60%] truncate">
              {item.label}
            </span>
            <span
              className="truncate text-xs"
              style={{ color: "var(--b-pitch-600)" }}
            >
              {item.detail}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SuggestedIcon({ icon }: { icon: Suggested["icon"] }) {
  if (typeof icon === "object")
    return <span className="w-6 text-center text-lg">{icon.emoji}</span>;
  return (
    <span
      className="w-6 h-6 shrink-0 grid place-items-center rounded-(--b-radius)"
      style={{ background: "var(--b-cement-200)" }}
    >
      <FaIcon name={ICONS[icon]} className="w-3 h-3" />
    </span>
  );
}
