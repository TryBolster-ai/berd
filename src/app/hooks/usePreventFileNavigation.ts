import { useEffect } from "react";

/** Keeps a file dropped beside a drop area from being opened in place of the app, which
    would lose whatever was being written. */
export function usePreventFileNavigation() {
  useEffect(() => {
    const prevent = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);
}
