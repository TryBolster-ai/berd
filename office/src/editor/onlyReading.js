/* What is different while nobody can change the file on this screen: for those who may only
   look, in an old version, and on a phone until somebody taps "Edit".

   The editor took no letters then, but it still offered to cut, insert and format, which
   did nothing, and a phone brought up its keyboard with every tap. */

/** The names of the three editors' programs in their windows. */
const PROGRAMS = { document: "DE", sheet: "SSE", slides: "PE" };

/** @returns {(on: boolean) => void} */
export function createOnlyReading({ kind, frame }) {
  const { body } = frame.document;
  return (on) => {
    // Hides the buttons on a phone, see look.css.
    body.classList.toggle("hq-looking", on);
    frame.dispatchEvent(new frame.Event("resize"));
    // For the right mouse button and a long press. Copying stays.
    frame[PROGRAMS[kind]].getController("DocumentHolder").SetDisabled(on);
    // Where the editor takes letters. Selecting and copying need it as well, so it stays
    // and only says that it wants no keyboard on the screen.
    const field = frame.document.getElementById("area_id");
    if (field) field.inputMode = on ? "none" : "";
  };
}
