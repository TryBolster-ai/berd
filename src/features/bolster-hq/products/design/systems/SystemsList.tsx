import { FaIcon } from "../../../components/FaIcon";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { Muted, Pill, plural } from "../../parts";
import type { DesignSystem } from "../../types";
import { ownCount } from "./own";
import { SystemThumb } from "./Samples";

/** "Used by Sales, Jobs and 3 more". */
export const usedByWords = ({ usedBy }: DesignSystem) => {
  if (!usedBy.length) return "Nothing uses it yet";
  const more = usedBy.length - 2;
  return more > 1
    ? `Used by ${usedBy.slice(0, 2).join(", ")} and ${more} more`
    : `Used by ${usedBy.join(", ")}`;
};

const followWords = (system: DesignSystem, parent?: DesignSystem) => {
  if (!parent) return "Follows none, every value is its own";
  const count = ownCount(system);
  return count
    ? `Follows ${parent.name}, ${plural(count, "value")} of its own`
    : `Follows ${parent.name} in everything`;
};

/** Every design system, with what it would touch and how far it went its own way. */
export function SystemsList({
  systems,
  openId,
  onOpen,
  onAdd,
}: {
  systems: DesignSystem[];
  openId: string;
  onOpen: (id: string) => void;
  /** Left out for people who may not add one. */
  onAdd?: () => void;
}) {
  const dark = useBolsterHqStore((s) => s.theme === "dark");
  return (
    <nav aria-label="Design systems" className="space-y-3">
      {systems.map((system) => {
        const open = system.id === openId;
        const parent = systems.find((s) => s.id === system.parentId);
        const isDraft =
          !system.usedBy.length &&
          !systems.some((s) => s.parentId === system.id);
        return (
          <button
            key={system.id}
            type="button"
            onClick={() => onOpen(system.id)}
            aria-current={open ? "page" : undefined}
            className="b-card w-full p-3 flex items-center gap-3 text-left"
            style={
              open
                ? {
                    background: "var(--b-blueprint-50)",
                    borderColor: "var(--b-blueprint)",
                  }
                : undefined
            }
          >
            <SystemThumb values={system.values} dark={dark} />
            <span className="min-w-0 space-y-0.5">
              <span className="flex items-center gap-2">
                <span
                  className="text-sm font-medium truncate"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {system.name}
                </span>
                {isDraft && <Pill tone="warn">Draft</Pill>}
              </span>
              <span
                className="block text-xs"
                style={{ color: "var(--b-pitch)" }}
              >
                {usedByWords(system)}
              </span>
              <Muted className="block">{followWords(system, parent)}</Muted>
            </span>
          </button>
        );
      })}
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="w-full h-20 flex items-center justify-center gap-2 rounded-(--b-radius-card) text-xs font-medium b-hover-btn"
          style={{
            border: "1px dashed var(--b-line-input)",
            color: "var(--b-pitch-600)",
          }}
        >
          <FaIcon name="plus" className="w-3 h-3" />
          New design system
        </button>
      )}
    </nav>
  );
}
