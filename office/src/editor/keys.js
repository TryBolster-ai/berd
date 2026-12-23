/* Keys that work differently here than in the editors as they come. */

/** Belong to HQ, also while the editor has the keyboard: ask an agent, and the panel
    beside the file. Only keys that mean nothing to people who write. Cmd+K stays with
    the editor, where it makes a link as in every other office program. This is also the
    way out of the editor for whoever has no mouse, as Tab writes a tab. */
const OF_HQ = new Set(["j", "\\"]);
/** Where the editor itself listens. In the fields of its dialogs a person undoes what
    they typed there. */
const OF_EDITOR = "area_id";

export function changeKeys({ frame, press, redo }) {
  const taken = (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return false;
    const key = e.key.toLowerCase();
    if (OF_HQ.has(key) && !e.shiftKey) {
      press(key);
      return true;
    }
    // The editors only know Cmd+Y, and Macs have Cmd+Shift+Z for this.
    if (key === "z" && e.shiftKey && e.target.id === OF_EDITOR) {
      redo();
      return true;
    }
    return false;
  };
  frame.addEventListener(
    "keydown",
    (e) => {
      if (!taken(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}
