import { FaIcon } from "../../components/FaIcon";
import { type HqFile, titleOf } from "../types";
import { DropMenu } from "./Menu";

/** What the name of a folder needs to be told apart from the others. */
const STEP_WIDTH = 150;

/**
 * Splits the folders on the way to something: those nearest to it show, and the ones
 * before them fold away when there is no room. All of them used to shrink together,
 * until a path six folders deep was a row of single letters.
 */
export function foldPath(parents: HqFile[], room: number) {
  const most = Math.max(room < 0 ? 0 : 1, Math.floor(room / STEP_WIDTH));
  const from = Math.max(0, parents.length - most);
  return { folded: parents.slice(0, from), shown: parents.slice(from) };
}

/** The folders that have no room, behind a button. */
export function FoldedSteps({
  folders,
  onOpen,
}: {
  folders: HqFile[];
  onOpen: (id: string) => void;
}) {
  if (folders.length === 0) return null;
  return (
    <DropMenu
      align="start"
      entries={folders.map((f) => ({
        label: titleOf(f),
        icon: "folder",
        onSelect: () => onOpen(f.id),
      }))}
    >
      <button
        type="button"
        aria-label="Folders in between"
        title="Folders in between"
        className="px-1.5 py-1.5 rounded-(--b-radius) b-hover-btn"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="ellipsis" className="w-3.5 h-3.5" />
      </button>
    </DropMenu>
  );
}
