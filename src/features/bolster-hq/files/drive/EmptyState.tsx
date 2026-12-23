import { FaIcon, type FaIconName } from "../../components/FaIcon";
import type { Destination } from "./actions";
import { NewMenu } from "./NewMenu";

/** What stands in place of a list with nothing in it, and what to do about it. */
export function EmptyState({
  icon,
  title,
  text,
  to = null,
  onClear,
}: {
  icon: FaIconName;
  title: string;
  text: string;
  /** Offers to make something here. */
  to?: Destination | null;
  /** Something hides the files, and this takes it away. */
  onClear?: () => void;
}) {
  return (
    <div
      className="my-3 min-h-80 grid place-items-center rounded-(--b-radius-card) p-6 text-center"
      style={{
        border: `1.5px dashed ${to ? "var(--b-line-input)" : "transparent"}`,
      }}
    >
      <div className="max-w-sm space-y-4">
        <span
          className="inline-grid place-items-center w-12 h-12 rounded-(--b-radius-card)"
          style={{
            background: "var(--b-cement-200)",
            color: "var(--b-pitch-600)",
          }}
        >
          <FaIcon name={icon} className="w-5 h-5" />
        </span>
        <div className="space-y-1">
          <h2 className="b-h text-lg">{title}</h2>
          <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
            {text}
          </p>
        </div>
        {to && (
          <NewMenu to={to} align="start">
            <button type="button" className="b-btn b-btn-secondary">
              <FaIcon name="plus" className="w-3.5 h-3.5" />
              New
            </button>
          </NewMenu>
        )}
        {onClear && (
          <button
            type="button"
            className="b-btn b-btn-secondary"
            onClick={onClear}
          >
            Show all files
          </button>
        )}
      </div>
    </div>
  );
}
