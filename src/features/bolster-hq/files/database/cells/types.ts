import type { RefObject } from "react";
import type { HqFile } from "../../types";
import type { CellValue, Column, Option } from "../model";

/** Where the focus goes when someone is done with a cell. */
export type Then = "down" | "right" | "left" | null;

export interface CellEditorProps {
  databaseId: string;
  column: Column;
  row: HqFile;
  value: CellValue;
  /** What was typed to open it, in place of what was there. */
  start?: string;
  /** True once it closes and has nothing more to save: after Escape, or when it said so
      itself. Closing takes the focus out of a field, which otherwise saves. */
  isOver: RefObject<boolean>;
  /**
   * Saves, and the editor may stay open for more.
   *
   * @param options new ones that the value has
   */
  onSave: (value: CellValue, options?: Option[]) => void;
  onClose: (then: Then) => void;
}
