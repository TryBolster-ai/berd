import type { HqFile } from "../../../types";
import type { ViewHere } from "../../ViewContext";
import type { RowLine } from "./lines";
import type { Box, Range, Sheet } from "./range";

/** What is selected in a table and what someone is typing in. */
export interface GridState {
  range: Range | null;
  /** The first cell of the range is being changed. */
  editing: { start?: string } | null;
  /** Whole rows, chosen with the box in front of them. By their id. */
  picked: ReadonlySet<string>;
  /** Where a range of rows started, for Shift. */
  pickedFrom: string | null;
}

export const RESTING: GridState = {
  range: null,
  editing: null,
  picked: new Set(),
  pickedFrom: null,
};

/** The table as it is on screen, for everything that works on it. */
export interface Grid {
  here: ViewHere;
  /** The rows on screen, those of closed groups left out. */
  lines: RowLine[];
  sheet: Sheet;
  state: GridState;
  box: Box | null;
  set: (change: Partial<GridState>) => void;
  /** Selects cells and brings the last one into sight. */
  select: (range: Range | null) => void;
  /** Rows with selected cells, or those that were picked. */
  chosenRows: () => HqFile[];
  /** Puts the focus back in the table. */
  focus: () => void;
}
