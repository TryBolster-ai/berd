import { FaIcon } from "../../components/FaIcon";
import { DropMenu, type MenuEntry } from "../ui/Menu";

/** The "+" on the line of a folder in the sidebar, with all that can go in it. */
export function AddButton({
  title,
  entries,
}: {
  title: string;
  entries: MenuEntry[];
}) {
  return (
    <DropMenu entries={entries} align="start">
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Add to ${title}`}
        title="Add to it"
        className="b-icon-btn b-icon-btn-sm b-hover-btn"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="plus" className="w-3.5 h-3.5" />
      </button>
    </DropMenu>
  );
}
