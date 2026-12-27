import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { useLooks } from "./useDrive";

/** List or grid, for every folder and list alike. In the list also how tall its lines
    are, as Bolster's density switch. */
export function ViewSwitch() {
  const { view, compact, setLooks } = useLooks();
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {view === "list" && (
        <button
          type="button"
          title={compact ? "Comfortable lines" : "Compact lines"}
          aria-label={compact ? "Comfortable lines" : "Compact lines"}
          aria-pressed={compact}
          onClick={() => setLooks({ compact: !compact })}
          className="w-8 h-8 grid place-items-center rounded-(--b-radius) b-hover-btn"
          style={{
            border: "1px solid var(--b-line-card)",
            color: "var(--b-pitch-600)",
          }}
        >
          <FaIcon
            name={compact ? "listBullet" : "panelLeft"}
            className="w-3.5 h-3.5"
          />
        </button>
      )}
      <fieldset
        aria-label="Show as"
        className="flex shrink-0 p-0.5 rounded-(--b-radius)"
        style={{ background: "var(--b-cement-200)" }}
      >
        <ViewButton
          icon="listBullet"
          label="List"
          on={view === "list"}
          onClick={() => setLooks({ view: "list" })}
        />
        <ViewButton
          icon="grid"
          label="Grid"
          on={view === "grid"}
          onClick={() => setLooks({ view: "grid" })}
        />
      </fieldset>
    </div>
  );
}

function ViewButton({
  icon,
  label,
  on,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className="w-8 h-7 grid place-items-center rounded-(--b-radius-control)"
      style={{
        background: on ? "var(--b-white)" : undefined,
        boxShadow: on ? "var(--b-shadow-xs)" : undefined,
        color: on ? "var(--b-pitch)" : "var(--b-pitch-500)",
      }}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5" />
    </button>
  );
}
