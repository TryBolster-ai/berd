import { FaIcon } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { FilesInbox } from "../panels/inbox/FilesInbox";
import { NewTemplate } from "../templates/NewTemplate";
import { canDo, type HqFile, titleOf } from "../types";
import { FoldedSteps, foldPath } from "../ui/FoldedSteps";
import { useWidth } from "../ui/useWidth";
import { useFiles } from "../useFiles";
import type { Destination } from "./actions";
import { isOver, useDrag } from "./drag";
import { FileMenuButton } from "./FileMenu";
import { FolderTitle } from "./FolderTitle";
import { NewMenu } from "./NewMenu";
import { PLACES, type Place } from "./places";
import { SearchBox } from "./SearchBox";
import { parentsOf } from "./tree";
import { driveActions } from "./useDrive";

/** The list it is in at the start of the path, and the open folder at its end. */
const ROOM_FOR_THE_NAME = 370;

/** The path to the open folder, the search box and the button for new things. */
export function DriveHeader({
  folder,
  place,
  to,
}: {
  folder: HqFile | null;
  place: Place;
  /** Where new things go. Null hides the button. */
  to: Destination | null;
}) {
  return (
    // Above the list, which the box for searching opens over.
    <header className="@container relative z-20">
      <div className="flex flex-wrap @3xl:flex-nowrap items-center gap-x-3 gap-y-2.5 min-h-10">
        {/* A long path gets a line of its own as long as it needs one. */}
        <div
          className={`flex-1 min-w-0 @3xl:basis-0 ${folder ? "basis-full" : ""}`}
        >
          {folder ? (
            <Path folder={folder} place={place} />
          ) : (
            <h1 className="b-h text-2xl truncate">Files</h1>
          )}
        </div>
        <div
          className={`flex items-center gap-2 w-full @3xl:w-auto ${folder ? "" : "@lg:w-auto"}`}
        >
          <FilesInbox />
          <SearchBox place={folder ? null : place} />
          {place === "templates" && !folder && (
            <NewTemplate>
              <button type="button" className="b-btn b-btn-bolster shrink-0">
                <FaIcon name="plus" className="w-3.5 h-3.5" />
                <span>
                  New <span className="max-sm:hidden">template</span>
                </span>
              </button>
            </NewTemplate>
          )}
          {to && (
            <NewMenu to={to}>
              <button type="button" className="b-btn b-btn-bolster shrink-0">
                <FaIcon name="plus" className="w-3.5 h-3.5" />
                New
              </button>
            </NewMenu>
          )}
        </div>
      </div>
    </header>
  );
}

function Path({ folder, place }: { folder: HqFile; place: Place }) {
  const files = useFiles((s) => s.files);
  const openFile = useBolsterHqStore((s) => s.openFile);
  const [path, width] = useWidth<HTMLElement>();
  const { folded, shown } = foldPath(
    parentsOf(files, folder),
    width - ROOM_FOR_THE_NAME,
  );
  return (
    <nav ref={path} aria-label="Location" className="flex items-center min-w-0">
      <Step
        keeps
        id={place === "all" ? null : undefined}
        onClick={() => driveActions.show(place)}
      >
        {PLACES[place].name}
      </Step>
      {folded.length > 0 && (
        <span className="flex items-center shrink-0">
          <FoldedSteps folders={folded} onOpen={openFile} />
          <Arrow />
        </span>
      )}
      {shown.map((p) => (
        <Step key={p.id} id={p.id} onClick={() => openFile(p.id)}>
          {titleOf(p)}
        </Step>
      ))}
      <FolderTitle key={folder.id} file={folder} />
      <FileMenuButton files={[folder]} />
      {folder.everyone === null && (
        <FaIcon
          name="lock"
          className="w-3.5 h-3.5 ml-1 shrink-0"
          style={{ color: "var(--b-pitch-500)" }}
        />
      )}
      {!canDo(folder, "editor") && (
        <span
          className="ml-2 text-xs whitespace-nowrap"
          style={{ color: "var(--b-pitch-500)" }}
        >
          View only
        </span>
      )}
    </nav>
  );
}

/** A folder on the way to the open one. Files can be dropped on it. */
function Step({
  id,
  keeps = false,
  children,
  onClick,
}: {
  /** Too short to be read with less room. */
  keeps?: boolean;
  /** Undefined for a list that files cannot be moved to. */
  id: string | null | undefined;
  children: string;
  onClick: () => void;
}) {
  const over = useDrag((s) => id !== undefined && isOver(s.over, id));
  return (
    <span
      className={`flex items-center ${keeps ? "shrink-0" : "min-w-0 shrink-[3]"}`}
    >
      <button
        type="button"
        onClick={onClick}
        data-drop-into={id === undefined ? undefined : (id ?? "")}
        className="px-1.5 py-1 rounded-(--b-radius) b-hover-btn truncate max-w-40 text-sm"
        style={{
          color: "var(--b-pitch-600)",
          background: over ? "var(--b-selected-bg)" : undefined,
          boxShadow: over ? "inset 0 0 0 1.5px var(--b-focus)" : undefined,
        }}
      >
        {children}
      </button>
      <Arrow />
    </span>
  );
}

const Arrow = () => (
  <FaIcon
    name="chevronRight"
    className="w-2.5 h-2.5 mx-0.5 shrink-0"
    style={{ color: "var(--b-pitch-400)" }}
  />
);
