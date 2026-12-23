import { createContext, useContext } from "react";
import type { HqFile } from "../types";
import type { Column, Looking, RowGroup, Values, View, World } from "./model";
import type { Database } from "./store/snapshot";

/** Everything the parts of a view need to know of where they are. */
export interface ViewHere {
  databaseId: string;
  database: Database;
  world: World<HqFile>;
  about: Looking;
  /** With what this person tries out in it. */
  view: View;
  /** A view that someone else shares. They may look but not change. */
  readOnly: boolean;
  /** In a page, where it is as high as its rows and does not scroll itself. */
  inPage: boolean;
  /** The columns it shows, in its order. */
  columns: Column[];
  rows: HqFile[];
  groups: RowGroup<HqFile>[] | null;
  hiddenGroups: string[];
  /** Something is typed in the search box. */
  searching: boolean;

  /** What scrolls, as soon as it is on screen. Not in a page, which scrolls itself. */
  scroller: HTMLElement | null;
  /** The row whose page is open beside the view. */
  openId: string | null;

  /** Keeps a row in the view while someone changes it, even when it stops fitting the
      filter halfway. Null when they are done. */
  hold: (id: string | null) => void;
  /** Shows a row's page, beside the view or as the view says. */
  openRow: (id: string) => void;
  /**
   * Makes a row that fits the view.
   *
   * @returns its id
   */
  addRow: (where?: {
    group?: string;
    before?: string | null;
    title?: string;
    values?: Values;
    template?: string | null;
  }) => string | null;
}

export const ViewContext = createContext<ViewHere | null>(null);

export function useViewHere(): ViewHere {
  const here = useContext(ViewContext);
  if (!here) throw new Error("Only inside a database view");
  return here;
}
