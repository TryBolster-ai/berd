import { useEffect, useRef } from "react";
import { FaIcon } from "../../../../../../components/FaIcon";
import type { Line } from "./lines";

/** The lines below the field. The field keeps the focus and has the keys. */
export function AskList({
  id,
  lines,
  active,
  onHover,
  label,
}: {
  id: string;
  lines: Line[];
  active: number;
  onHover: (index: number) => void;
  label: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current
      ?.querySelector(`[id="${id}-${active}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [id, active]);
  if (lines.length === 0) return null;
  return (
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label={label}
      className="b-ask-list b-scroll"
    >
      {lines.map((line, i) => (
        <div key={line.key} role="presentation">
          {line.group && line.group !== lines[i - 1]?.group && (
            <div className="b-eyebrow px-2 pt-2 pb-1">{line.group}</div>
          )}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: the field has the keys */}
          {/* biome-ignore lint/a11y/useFocusableInteractive: the field has the focus */}
          <div
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === active}
            className="b-suggestion"
            onMouseMove={() => i !== active && onHover(i)}
            // Before the click, or the field would lose the focus.
            onMouseDown={(e) => e.preventDefault()}
            onClick={line.run}
          >
            <FaIcon name={line.icon} className="w-3.5 h-3.5 mx-0.5 shrink-0" />
            <span className="flex-1 truncate">{line.label}</span>
            {line.keys && <kbd>{line.keys}</kbd>}
            {line.more && <FaIcon name="chevronRight" className="w-3 h-3" />}
          </div>
        </div>
      ))}
    </div>
  );
}
