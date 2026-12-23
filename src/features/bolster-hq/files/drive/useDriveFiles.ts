import { useMemo } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { canDo, type HqFile } from "../types";
import { useFiles } from "../useFiles";
import type { Destination } from "./actions";
import { fitsFilters } from "./filters";
import { filesAt, filesInFolder, type Place, placeOf } from "./places";
import { firstSort, type Moment, type Sort, sortFiles } from "./sorting";
import { inTrash } from "./tree";
import { driveActions, useDrive, useLooks } from "./useDrive";
import { useSearch } from "./useSearch";

const MOMENTS: Partial<Record<Place, Moment>> = {
  recent: "opened",
  trash: "trashed",
};

/** The list on the screen: what is in the open folder or place, or what a search
    found, narrowed down and in order. */
export function useDriveFiles(folder: HqFile | null) {
  const files = useFiles((s) => s.files);
  const notices = useFiles((s) => s.notices);
  const me = useBolsterHqStore((s) => s.currentUserId);
  const people = useBolsterHqStore((s) => s.people);
  const chosenPlace = useDrive((s) => s.place);
  const momentSort = useDrive((s) => s.momentSort);
  const query = useDrive((s) => s.query);
  const filters = useDrive((s) => s.filters);
  const { sort: kept, setLooks } = useLooks();
  const place: Place = folder ? placeOf(files, folder) : chosenPlace;
  // The box looks for templates there, see TemplatesPlace.
  const results = useSearch(place === "templates" && !folder ? "" : query);
  const moment: Moment =
    results || folder ? "changed" : (MOMENTS[place] ?? "changed");
  const usual = moment === "changed";
  const sort = usual ? kept : (momentSort ?? firstSort(moment));

  const all = useMemo(() => {
    if (results) return results.files;
    if (folder) return filesInFolder(files, folder);
    const shared = new Set(
      notices.filter((n) => n.kind === "shared").map((n) => n.fileId),
    );
    return filesAt(chosenPlace, files, { me, shared });
  }, [results, folder, files, notices, chosenPlace, me]);

  const { by, down } = sort;
  const list = useMemo(() => {
    const narrowed = all.filter((f) => fitsFilters(f, filters));
    // A search is in the order of how well each fits.
    if (results) return narrowed;
    const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "";
    return sortFiles(narrowed, { by, down }, nameOf);
  }, [all, filters, results, by, down, people]);

  const mayAdd = folder
    ? canDo(folder, "editor") && !inTrash(files, folder)
    : !["trash", "everyone", "templates"].includes(place);
  const to: Destination | null = mayAdd
    ? { parentId: folder?.id ?? null, onlyMine: place === "private" }
    : null;

  return {
    place,
    /** Before the filters. */
    all,
    list,
    results,
    moment,
    sort,
    setSort: (next: Sort) =>
      usual ? setLooks({ sort: next }) : driveActions.sortMoments(next),
    to,
  };
}
