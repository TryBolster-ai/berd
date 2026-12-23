/** Opens the right-click menu of something from a button in it, so that there is one
    menu for both. */
export function openMenuFrom(button: Element) {
  const { left, bottom } = button.getBoundingClientRect();
  button.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: left,
      clientY: bottom + 2,
    }),
  );
}
