import { create } from "zustand";

/* The page of a row that is open beside a view or over it. There is one at a time, also
   when a page shows several databases. */

interface Peeking {
  /** The view it was opened from, which draws it. */
  frame: string | null;
  id: string | null;
  how: "side" | "center";
}

export const usePeek = create<Peeking>(() => ({
  frame: null,
  id: null,
  how: "side",
}));

export const peekActions = {
  open: (frame: string, id: string, how: "side" | "center") =>
    usePeek.setState({ frame, id, how }),
  /** Another row in the same place. */
  show: (id: string) => usePeek.setState({ id }),
  setHow: (how: "side" | "center") => usePeek.setState({ how }),
  close: () => usePeek.setState({ frame: null, id: null }),
};
