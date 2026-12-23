/** Opens the window for finding and replacing. The editors only have a key for it,
    Ctrl+H, which is far from the others on a Mac.
    @param frame the window that the editor runs in */
export const openReplace = (frame) =>
  void frame.document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "h", keyCode: 72, ctrlKey: true }),
  );
