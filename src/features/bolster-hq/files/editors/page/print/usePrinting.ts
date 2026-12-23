import { useEffect } from "react";
import "./print.css";

const DARK = "bolster-dark";

/** Prints on white, also for people who use HQ dark. The browser tells of every way
    to print: the menu of the page, its own menu and the keyboard. */
export function usePrinting() {
  useEffect(() => {
    let wasDark: Element[] = [];
    const before = () => {
      const dark = [...document.querySelectorAll(`.${DARK}`)];
      for (const el of dark) el.classList.remove(DARK);
      // Some browsers tell twice, and the second time nothing is dark any more.
      wasDark.push(...dark);
    };
    const after = () => {
      for (const el of wasDark) el.classList.add(DARK);
      wasDark = [];
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
      after();
    };
  }, []);
}
