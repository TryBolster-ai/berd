import type { Editor } from "@tiptap/core";
import { Floating } from "../common/Floating";
import { Calendar } from "./Calendar";
import { calendar, closeCalendar } from "./calendarState";

/** The calendar of a day in the text, opened by a click on it. */
export function MentionCalendar({ editor }: { editor: Editor }) {
  const open = calendar.use(editor, (s) => s.open);
  if (!open) return null;
  return (
    <Floating
      key={open.day}
      editor={editor}
      anchor={() =>
        open.dom.isConnected ? open.dom.getBoundingClientRect() : null
      }
      onClose={() => closeCalendar(editor)}
      label="Choose a day"
      className="w-64"
      room={330}
    >
      <Calendar
        day={open.day}
        onPick={(day) => {
          open.pick(day);
          closeCalendar(editor);
          editor.commands.focus();
        }}
      />
    </Floating>
  );
}
