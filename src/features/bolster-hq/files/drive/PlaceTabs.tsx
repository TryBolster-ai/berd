import { useEffect, useRef } from "react";
import { FaIcon } from "../../components/FaIcon";
import { useMay } from "../../lib/permissions";
import { useFiles } from "../useFiles";
import { isOver, useDrag } from "./drag";
import { ofOthers, PLACES, type Place } from "./places";
import { driveActions } from "./useDrive";

const TABS: Place[] = [
  "all",
  "recent",
  "shared",
  "private",
  "starred",
  "templates",
  "trash",
  "everyone",
];

/** The lists of the Drive. "Everyone's files" is there for admins once someone has
    a file that is private to them. */
export function PlaceTabs({ place }: { place: Place }) {
  const isAdmin = useMay("admin");
  const others = useFiles((s) => ofOthers(s.files).length > 0);
  const overTop = useDrag((s) => isOver(s.over, null));
  const nav = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: when another one is open
  useEffect(() => {
    // On a phone most of them are out of sight, also the one a link led to.
    nav.current
      ?.querySelector("[aria-current]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [place]);
  return (
    <nav
      ref={nav}
      aria-label="Lists of files"
      className="flex gap-0.5 overflow-x-auto b-no-scrollbar -mx-1 px-1 py-0.5"
    >
      {TABS.filter((t) => t !== "everyone" || (isAdmin && others)).map((t) => {
        const on = t === place;
        const over = t === "all" && overTop;
        return (
          <button
            key={t}
            type="button"
            aria-current={on ? "page" : undefined}
            data-drop-into={t === "all" ? "" : undefined}
            onClick={() => driveActions.show(t)}
            className={`flex items-center gap-2 h-8 px-3 rounded-(--b-radius) text-sm font-medium whitespace-nowrap shrink-0 ${on ? "" : "b-hover-btn"}`}
            style={{
              background: over
                ? "var(--b-selected-bg)"
                : on
                  ? "var(--b-nav-active-bg)"
                  : undefined,
              color: on ? "var(--b-nav-active-fg)" : "var(--b-pitch-600)",
              boxShadow: over ? "inset 0 0 0 1.5px var(--b-focus)" : undefined,
            }}
          >
            <FaIcon name={PLACES[t].icon} className="w-3.5 h-3.5" />
            {PLACES[t].name}
          </button>
        );
      })}
    </nav>
  );
}
