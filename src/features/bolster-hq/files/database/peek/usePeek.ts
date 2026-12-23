import { create } from "zustand";

/* The page of a row that is open beside a view or over it. There is one at a time, also
   when a page shows several databases. */

interface Peeking {
  /** The view it was opened from, which draws it. */
  frame: string | null;
  id: string | null;
  how: "side" | "center";
  /** Where the comments, the history and the agent of the row go when it lies over the
      file behind it. Null when it is beside it, where they have their usual place. */
  panelPlace: HTMLElement | null;
}

export const usePeek = create<Peeking>(() => ({
  frame: null,
  id: null,
  how: "side",
  panelPlace: null,
}));

export const peekActions = {
  open: (frame: string, id: string, how: "side" | "center") =>
    usePeek.setState({ frame, id, how }),
  /** Another row in the same place. */
  show: (id: string) => usePeek.setState({ id }),
  setHow: (how: "side" | "center") => usePeek.setState({ how }),
  /** A ref for the element. */
  setPanelPlace: (panelPlace: HTMLElement | null) =>
    usePeek.setState({ panelPlace }),
  close: () => usePeek.setState({ frame: null, id: null }),
};
