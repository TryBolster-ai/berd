import { create } from "zustand";

/**
 * The folder that the marketplace was opened from, so that what is added there goes in it.
 * A folder of "Stuff" could not offer apps before: they went to the end of the sidebar,
 * whichever folder somebody had asked for one in.
 *
 * Only while the marketplace is on the screen. Whoever comes back to it later adds apps to
 * the sidebar again, as from everywhere else.
 */
interface Folder {
  title: string;
  /** @param id of an item of the sidebar */
  put: (id: string) => void;
}
export const useAddingTo = create<{ folder: Folder | null }>(() => ({
  folder: null,
}));

export const addAppsTo = (folder: Folder | null) =>
  useAddingTo.setState({ folder });
