import type { Editor } from "@tiptap/core";
import { perEditor } from "../common/perEditor";
import type { Day } from "./dates";

interface OpenCalendar {
  /** The day in the text that it belongs to. */
  dom: HTMLElement;
  day: Day;
  pick: (day: Day) => void;
}

export const calendar = perEditor<{ open: OpenCalendar | null }>(() => ({
  open: null,
}));

export const openCalendar = (editor: Editor, open: OpenCalendar) =>
  calendar.set(editor, { open });

export const closeCalendar = (editor: Editor) =>
  calendar.set(editor, { open: null });

/** When the day is deleted, also by someone else, its calendar goes with it. */
export function closeCalendarOf(editor: Editor, dom: HTMLElement) {
  if (calendar.get(editor).open?.dom === dom) closeCalendar(editor);
}
