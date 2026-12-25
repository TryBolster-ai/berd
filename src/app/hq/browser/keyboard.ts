/** A page has the keyboard now, so HQ lets go of its cursor. Otherwise it would go on blinking
    in the message box, and when the page is gone, letters that were meant for it could end up
    there, a password among them. This does not take the keyboard back from the page.

    HQ hears nothing of the press into the page either. Its open menus close with one of their
    own, as with a press anywhere else. */
export function letGo() {
  document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  const { activeElement } = document;
  if (activeElement instanceof HTMLElement && activeElement !== document.body)
    activeElement.blur();
}
