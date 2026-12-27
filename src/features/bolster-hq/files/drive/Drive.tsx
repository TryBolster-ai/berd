import { useEffect, useLayoutEffect, useRef } from "react";
import type { AlsoItem } from "./AlsoItems";
import { FaIcon } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { Notice } from "../ui/Notice";
import { titleOf } from "../types";
import { useFiles } from "../useFiles";
import { DriveHeader } from "./DriveHeader";
import { DriveNotes } from "./DriveNotes";
import { DropHint } from "./DropHint";
import { useDrag } from "./drag";
import { EmptyState } from "./EmptyState";
import { FileArea } from "./FileArea";
import { FilesLayer } from "./FilesLayer";
import { FilterBar } from "./FilterBar";
import { useDesktopDrops, useFileDrops } from "./fileDrops";
import { hasFilters } from "./filters";
import { PlaceTabs } from "./PlaceTabs";
import { Preview } from "./Preview";
import { TemplatesPlace } from "../templates/TemplatesPlace";
import { PLACES } from "./places";
import { SelectionBar } from "./SelectionBar";
import { still } from "./selection";
import { shownIn } from "./tree";
import { uploadTo } from "./uploads";
import { driveActions, useDrive } from "./useDrive";
import { useDriveFiles } from "./useDriveFiles";
import { ViewSwitch } from "./ViewSwitch";

/** Files rest over a folder this long before it opens, to put them deeper. */
const OPENS_AFTER_MS = 900;

/**
 * The company's files, to look through and tidy up.
 *
 * @param folderId the open folder, or null for the lists at the top
 * @param also what the open folder holds besides files, such as products, channels and
 *   pages put there in Stuff. Shown as lines of the list
 */
export function Drive({
  folderId,
  also = [],
}: {
  folderId: string | null;
  also?: AlsoItem[];
}) {
  const files = useFiles((s) => s.files);
  const loaded = useFiles((s) => s.loaded);
  const problem = useFiles((s) => s.problem);
  const folder = folderId ? (files[folderId] ?? null) : null;
  const root = useRef<HTMLDivElement>(null);

  const { place, all, list, results, moment, sort, setSort, to } =
    useDriveFiles(folder);
  const filters = useDrive((s) => s.filters);
  const selection = useDrive((s) => s.selection);
  const previewing = useDrive((s) => s.previewing);

  /** To the list the folder shows in, and not the one that was open before it. */
  const goUp = () => {
    const up = folder && shownIn(files, folder.id);
    if (up) useBolsterHqStore.getState().openFile(up);
    else driveActions.show(place);
  };

  useLayoutEffect(() => driveActions.enter(folderId), [folderId]);
  // Files that others move away or delete do not stay selected.
  useEffect(() => {
    if (!loaded) return;
    const kept = still(
      selection,
      list.map((f) => f.id),
    );
    if (kept !== selection) driveActions.select(kept);
    const { renaming } = useDrive.getState();
    if (renaming && !list.some((f) => f.id === renaming.id))
      driveActions.rename(null);
  }, [list, loaded, selection]);
  useOpenOnHover(folderId);

  const drops = useFileDrops(to);
  const fromDesktop = useDesktopDrops(
    root,
    (brought) => to && void uploadTo(brought, to),
  );

  if (!loaded && problem)
    return <Notice title="Files could not be loaded" text={problem} />;

  const chosen = list.filter((f) => selection.ids.has(f.id));
  const narrowed = hasFilters(filters) && all.length > 0;
  // A search or a filter is about files, so what else is in the folder steps aside.
  const alsoShown = folder && !results && !hasFilters(filters) ? also : [];
  const empty = !loaded ? (
    <Loading />
  ) : narrowed ? (
    <EmptyState
      icon="filter"
      title="No files fit these filters"
      text="Take one away to see more."
      onClear={driveActions.clearFilters}
    />
  ) : results ? (
    results.searching ? (
      <Loading />
    ) : (
      <EmptyState
        icon="search"
        title="Nothing found"
        text={
          results.problem ??
          "No file you can open has these words in its name or in it."
        }
        onClear={() => driveActions.search("")}
      />
    )
  ) : folder ? (
    <EmptyState
      icon={folder.trashed ? "trash" : "folderOpen"}
      title={also ? "No files in this folder" : "This folder is empty"}
      text={
        to
          ? "Drop files or folders here, or make something new."
          : also
            ? "Nobody has put one here."
            : "There is nothing in it."
      }
      to={to}
    />
  ) : (
    <EmptyState
      icon={PLACES[place].icon}
      {...PLACES[place].empty}
      to={place === "all" || place === "private" ? to : null}
    />
  );

  if (place === "templates" && !folder)
    return (
      <div data-file-drop className="h-full flex flex-col min-h-0">
        <div className="shrink-0 px-3 sm:px-6 pt-5 pb-1 space-y-3">
          <DriveHeader folder={null} place={place} to={null} />
          <PlaceTabs place={place} />
        </div>
        <TemplatesPlace />
        <FilesLayer />
      </div>
    );

  return (
    <div
      ref={root}
      data-file-drop
      className="h-full flex flex-col min-h-0 relative"
      // Empty space in a folder is a place to drop on too.
      data-drop-into={folder ? folder.id : place === "all" ? "" : undefined}
      {...drops.handlers}
    >
      <div className="shrink-0 px-3 sm:px-6 pt-5 pb-3 space-y-3">
        <DriveHeader folder={folder} place={place} to={to} />
        <PlaceTabs place={place} />
        <DriveNotes place={place} folder={folder} files={all} />
      </div>
      {/* The list as a card with its toolbar on top, as Bolster's lists since release
          1010. The filters and the list used to lie straight on the page. */}
      <div className="relative flex-1 min-h-0 flex flex-col mx-3 sm:mx-6 mb-3 b-card overflow-hidden">
        <div
          className="shrink-0 h-12 flex items-center gap-2 px-3"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div className="flex-1 min-w-0">
            <FilterBar
              files={all}
              moment={moment}
              sort={sort}
              onSort={results ? null : setSort}
            />
          </div>
          <ViewSwitch />
        </div>
        <FileArea
          files={list}
          sort={sort}
          onSort={setSort}
          moment={moment}
          results={results}
          to={to}
          goUp={folder && goUp}
          empty={empty}
          also={alsoShown}
        />
        {/* What can be done with the selection floats over the list, in the middle, as
            Bolster's bulk bar. It used to take the place of the filters. */}
        {chosen.length > 0 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)]">
            <SelectionBar files={chosen} floating />
          </div>
        )}
      </div>
      {to && (drops.over || fromDesktop) && (
        <DropHint
          to={
            folder
              ? titleOf(folder)
              : place === "private"
                ? "your private files"
                : "All files"
          }
        />
      )}
      {previewing && selection.active && (
        <Preview files={list} fileId={selection.active} />
      )}
      <FilesLayer />
    </div>
  );
}

function Loading() {
  return (
    <div className="h-60 grid place-items-center" role="status">
      <FaIcon
        name="refresh"
        spin
        className="w-5 h-5"
        style={{ color: "var(--b-pitch-500)" }}
      />
      <span className="sr-only">Loading files</span>
    </div>
  );
}

/** A folder opens when files are held over it for a moment, whether they come from
    HQ or from the computer. */
function useOpenOnHover(folderId: string | null) {
  const over = useDrag((s) =>
    s.over?.kind === "into" && s.over.inDrive ? s.over.id : null,
  );
  useEffect(() => {
    if (!over || over === folderId) return;
    const timer = setTimeout(
      () => useBolsterHqStore.getState().openFile(over),
      OPENS_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [over, folderId]);
}
