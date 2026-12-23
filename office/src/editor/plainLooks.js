/* Switching bold off again.

   Whoever writes a bold word presses Cmd+B before and after it. The editor then notes "not
   bold" for everything written from there on, also for the lines below, and a note
   on the words counts more than a style. So after one bold word no heading was bold any
   more. Now switching something off takes the note away when the words are plain without it. It
   only stays where it is needed: for a word in a heading that should not be bold. */

const SETTERS = {
  Bold: "SetBold",
  Italic: "SetItalic",
  Underline: "SetUnderline",
  Strikeout: "SetStrikeout",
};

/** @param frame the window that the editor runs in */
export function mendSwitchingOff(frame) {
  // A piece of text that looks the same all through.
  const piece = frame.AscCommonWord.ParaRun.prototype;
  const { Apply_TextPr } = piece;
  /** Every button and key for how words look ends up here. When only a part of the piece
      changes, it is cut, and comes back as what is before, the part, and what is behind. */
  piece.Apply_TextPr = function (look, ...how) {
    const cut = Apply_TextPr.call(this, look, ...how);
    dropNotes(cut ? cut[1] : this, look);
    return cut;
  };
}

function dropNotes(piece, look) {
  if (!piece.Paragraph) return;
  for (const [name, set] of Object.entries(SETTERS)) {
    if (look?.[name] !== false || piece.Pr[name] !== false) continue;
    piece[set](undefined);
    if (piece.Get_CompiledPr(false)[name]) {
      piece[set](false);
      continue;
    }
    // The end of a paragraph has a look too, which the next paragraph begins with.
    if (piece.IsParaEndRun()) piece.Paragraph.TextPr[set](undefined);
  }
}
