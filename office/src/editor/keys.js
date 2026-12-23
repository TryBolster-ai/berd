/* Keys that work differently here than in the editors as they come. */

/** Belong to HQ, also while the editor has the keyboard: ask an agent, the panel beside
    the file, and printing. Only keys that mean nothing to people who write. Cmd+K stays with
    the editor, where it makes a link as in every other office program. This is also the
    way out of the editor for whoever has no mouse, as Tab writes a tab. */
const OF_HQ = new Set(["j", "\\", "p"]);
/** With Alt as well, as in Google Docs. By the place on the keyboard: on a Mac, Alt makes
    another letter of it. */
const COMMENT = "KeyM";
/** Where the editor itself listens. In the fields of its dialogs a person undoes what
    they typed there. */
const OF_EDITOR = "area_id";

export function changeKeys({ frame, press, comment, redo }) {
  const taken = (e) => {
    if (!(e.metaKey || e.ctrlKey)) return false;
    if (e.altKey) {
      if (e.code !== COMMENT) return false;
      comment();
      return true;
    }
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
  // The editors take Cmd+Alt for AltGr, which writes signs, and so missed every key with
  // both, such as Cmd+Alt+1 for a heading. Only Macs have Cmd, and they have no AltGr.
  const { getAltGr } = frame.AscCommon;
  frame.AscCommon.getAltGr = (e) => !e.metaKey && getAltGr(e);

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
