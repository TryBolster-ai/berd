import { create } from "zustand";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { useFiles } from "../useFiles";
import type { Destination } from "./actions";
import { type Filters, NO_FILTERS } from "./filters";
import type { Place } from "./places";
import { NOTHING, only, type Selection, standingOn } from "./selection";
import { firstSort, type Sort } from "./sorting";
import { isTouchScreen } from "./touch";

export type View = "list" | "grid";

interface DriveState {
  /** The folder it showed last. */
  folderId: string | null;
  /** Which list is open. While a folder is open, that decides. */
  place: Place;
  /** The order of the lists that are about a date of their own. They start with the
      latest, whatever the order of the others. */
  momentSort: Sort | null;
  query: string;
  filters: Filters;
  selection: Selection;
  /** The file whose name is being changed in the list, and what was typed so far.
      Not kept in the field, because its line is drawn again when others add or
      rename files above it, and the typed name would be lost. */
  renaming: { id: string; typed: string | null } | null;
  /** The selected file is shown large. */
  previewing: boolean;
  /** Counts each time someone goes to the list, which then takes the keyboard. */
  visit: number;
}

/* What the Drive shows. Kept outside its screen, so that someone who opens a file
   and comes back finds the list as they left it. */
export const useDrive = create<DriveState>(() => ({
  folderId: null,
  place: "all",
  momentSort: null,
  query: "",
  filters: NO_FILTERS,
  selection: NOTHING,
  renaming: null,
  previewing: false,
  visit: 0,
}));

export const driveActions = {
  /** Opens one of the lists, without the search and filters of the last one. */
  show(place: Place) {
    useDrive.setState((s) => ({
      visit: s.visit + 1,
      place,
      momentSort: null,
      query: "",
      filters: NO_FILTERS,
      selection: NOTHING,
      renaming: null,
      previewing: false,
    }));
    useBolsterHqStore.getState().openFile(null);
  },
  /** Called when a folder shows. Coming back to the same one changes nothing, and
      going up puts the keyboard on the folder that was open, to go on from there.
      It used to select that folder, which hid the filters. Not on a phone, where
      the mark around it would mean nothing. */
  enter(folderId: string | null) {
    const { folderId: last } = useDrive.getState();
    if (last === folderId) return;
    const cameUp =
      last !== null &&
      !isTouchScreen() &&
      useFiles.getState().files[last]?.parentId === folderId;
    useDrive.setState((s) => ({
      visit: s.visit + 1,
      folderId,
      query: "",
      filters: NO_FILTERS,
      selection: cameUp ? standingOn(last) : NOTHING,
      renaming: null,
      previewing: false,
    }));
  },
  sortMoments: (momentSort: Sort) => useDrive.setState({ momentSort }),
  /** From the search box to what it found. */
  goToList: () => useDrive.setState((s) => ({ visit: s.visit + 1 })),
  search: (query: string) =>
    useDrive.setState({ query, selection: NOTHING, renaming: null }),
  filter: (filters: Partial<Filters>) =>
    useDrive.setState((s) => ({ filters: { ...s.filters, ...filters } })),
  clearFilters: () => useDrive.setState({ filters: NO_FILTERS }),
  select: (selection: Selection) => useDrive.setState({ selection }),
  /** Starts changing a name. Null ends it. */
  rename: (id: string | null) =>
    useDrive.setState({ renaming: id === null ? null : { id, typed: null } }),
  typeName: (typed: string) =>
    useDrive.setState(({ renaming }) => ({
      renaming: renaming && { ...renaming, typed },
    })),
  /** Shows something new where it was put, with its name ready to change. A search, a
      filter or a list about something else, such as Recent, would hide it. */
  nameNew: (id: string, to: Destination) =>
    useDrive.setState((s) => ({
      // Or `enter` would end the naming, when the list was not open.
      folderId: to.parentId,
      place: to.parentId ? s.place : to.onlyMine ? "private" : "all",
      query: "",
      filters: NO_FILTERS,
      selection: only(id),
      renaming: { id, typed: null },
    })),
  preview: (previewing: boolean) => useDrive.setState({ previewing }),
};

interface Looks {
  view: View;
  sort: Sort;
  /** Shorter lines in the list, as Bolster's density switch gives. */
  compact: boolean;
}
const LOOKS: Looks = { view: "list", sort: firstSort("title"), compact: false };
const keyFor = (personId: string) => `bolster-hq:drive:${personId}`;

const readLooks = (personId: string): Looks => {
  try {
    return {
      ...LOOKS,
      ...JSON.parse(localStorage.getItem(keyFor(personId)) ?? "{}"),
    };
  } catch {
    return LOOKS;
  }
};

/** What people changed since HQ opened. */
const useLooksStore = create<Record<string, Looks>>(() => ({}));
const readOnce = new Map<string, Looks>();

/** List or grid, and the order. Remembered for each person on this device. */
export function useLooks() {
  const me = useBolsterHqStore((s) => s.currentUserId);
  const changed = useLooksStore((s) => s[me]);
  if (!readOnce.has(me)) readOnce.set(me, readLooks(me));
  const looks = changed ?? readOnce.get(me) ?? LOOKS;
  return {
    ...looks,
    setLooks(change: Partial<Looks>) {
      const next = { ...looks, ...change };
      useLooksStore.setState({ [me]: next });
      try {
        localStorage.setItem(keyFor(me), JSON.stringify(next));
      } catch {
        // Storage can be blocked. It still holds until HQ closes.
      }
    },
  };
}
