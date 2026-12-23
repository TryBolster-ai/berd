/* Cmd+Shift+V, which pastes only what cells show: no formulas and no looks, as in Google
   Sheets.

   The browser hands over plain text for this key. So a copied 1/3 came back as 0.33, the
   way it was shown, and a date as whatever its letters look like. When the text is what
   somebody copied in this very file, the cells themselves are pasted, and the editor is
   told to take only their values. Text from elsewhere stays the text it is. */

/** On a Mac the key goes through the browser's menu first. */
const SOON_MS = 500;

/** @param core the editor, see engine.js
    @param frame the window that the editor runs in
    @returns what to call when the key is pressed. The browser pastes a moment later. */
export function createPastingOfValues({ core, frame }) {
  const { Asc: names, AscCommon: common } = frame;
  const { Text: TEXT, Html: HTML } = common.c_oAscClipboardDataFormat;
  /** What was copied last, as the editor wrote it: a text for each format. */
  let copied = {};
  let isAsked = false;

  // The browser may write lines in its own way.
  const linesOf = (text = "") => text.replace(/\r\n?/g, "\n").trimEnd();
  /** Copying and cutting, with a key or a button, all ask for the cells here. */
  const { asc_CheckCopy } = core;
  core.asc_CheckCopy = (clipboard, ...more) => {
    const now = {};
    const both = Object.create(clipboard, {
      pushData: {
        value(format, content) {
          now[format] = content;
          clipboard.pushData(format, content);
        },
      },
    });
    const answer = asc_CheckCopy.call(core, both, ...more);
    copied = now;
    return answer;
  };

  frame.addEventListener(
    "paste",
    (e) => {
      if (!isAsked) return;
      isAsked = false;
      const text = e.clipboardData.getData("text/plain");
      if (!copied[HTML] || linesOf(copied[TEXT]) !== linesOf(text)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const wish = new names.SpecialPasteProps();
      wish.asc_setProps(names.c_oSpecialPasteProps.pasteOnlyValues);
      // The editor forgets it after this one.
      common.g_specialPasteHelper.specialPasteProps = wish;
      const clipboardData = new frame.DataTransfer();
      clipboardData.setData("text/plain", copied[TEXT]);
      clipboardData.setData("text/html", copied[HTML]);
      e.target.dispatchEvent(
        new frame.ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    true,
  );

  let end;
  return () => {
    isAsked = true;
    // There may be nothing to paste, and the next paste is another one.
    clearTimeout(end);
    end = setTimeout(() => {
      isAsked = false;
    }, SOON_MS);
  };
}
