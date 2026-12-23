import { type ReactNode, useRef } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { dragInList } from "./drag";

/** A list that people put in order: with the handle in front of each line, or with Alt
    and the arrow keys on it. */
export function SortableList<T extends { id: string }>({
  items,
  nameOf,
  onMove,
  children,
  fixed,
}: {
  items: T[];
  nameOf: (item: T) => string;
  onMove: (id: string, before: string | null) => void;
  children: (item: T) => ReactNode;
  /** One that stays where it is. */
  fixed?: (item: T) => boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const step = (at: number, by: 1 | -1) => {
    const next = items[by === 1 ? at + 2 : at - 1];
    const isEnd = by === 1 ? at === items.length - 1 : at === 0;
    if (isEnd || (by === -1 && fixed?.(items[at - 1]))) return;
    onMove(items[at].id, next?.id ?? null);
  };
  return (
    <div ref={list} data-list="">
      {items.map((item, i) => (
        <div key={item.id} data-item={item.id} className="flex items-center">
          {fixed?.(item) ? (
            <span className="w-6" />
          ) : (
            <button
              type="button"
              className="b-db-grip"
              aria-label={`Move ${nameOf(item)}`}
              title="Drag, or Alt and an arrow key"
              onPointerDown={(e) => {
                if (!list.current) return;
                dragInList(e, {
                  list: list.current,
                  look: e.currentTarget.parentElement as HTMLElement,
                  axis: "y",
                  onMove: (before) =>
                    before !== item.id && onMove(item.id, before),
                });
              }}
              onKeyDown={(e) => {
                if (!e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key))
                  return;
                e.preventDefault();
                step(i, e.key === "ArrowDown" ? 1 : -1);
              }}
            >
              <FaIcon name="gripVertical" className="h-3 w-3" />
            </button>
          )}
          <div className="min-w-0 flex-1">{children(item)}</div>
        </div>
      ))}
    </div>
  );
}
