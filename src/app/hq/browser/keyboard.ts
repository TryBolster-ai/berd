import { useEffect, useRef } from "react";
import { whenPlaced } from "./spots";

/** For the words that take the place of a page, such as that it did not open. When the page
    had the keyboard, nothing has it now, and no key of HQ's works until the person presses
    somewhere. So it comes to these words, where letters do nothing and Tab leads to the
    buttons. Whoever writes somewhere else in HQ keeps it.
    @param id the page, which gives the keyboard away only when it is put away
    @returns for the element with the words, which needs `tabIndex={-1}` */
export function useKeyboardOf(id: string | undefined) {
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!id) return;
    void whenPlaced(id).then(() => {
      if (document.activeElement === document.body)
        words.current?.focus({ preventScroll: true });
    });
  }, [id]);
  return words;
}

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
