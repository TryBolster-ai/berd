import { useRef } from "react";

/** A phone or tablet, with a finger and no mouse or keys. */
export const isTouchScreen = () =>
  window.matchMedia?.("(pointer: coarse)").matches ?? false;

/**
 * For a part of the screen that has a right-click menu. A finger held down opens
 * that menu too, but lifting it then counts as a tap, which closed the menu again
 * or opened the file under it. So that one tap is left out.
 *
 * @returns `onOpen` for when the menu opens, and handlers for the element
 */
export function useHeldMenu() {
  const down = useRef(false);
  const held = useRef(false);
  return {
    onOpen() {
      held.current = down.current;
    },
    handlers: {
      onPointerDownCapture(e: React.PointerEvent) {
        down.current = e.pointerType === "touch";
        held.current = false;
      },
      onTouchEndCapture(e: React.TouchEvent) {
        if (held.current) e.preventDefault();
        down.current = false;
      },
    },
  };
}
