import { useEffect } from "react";
import { openFileActions } from "../../screen/useOpenFile";
import type { HqFile } from "../../types";
import { useSteps } from "./steps";

/** The box in the panel to write to the agent, for the key to find it. */
export const BOX = "data-agent-box";

/** Where they were in the file, to go on there. */
let cameFrom: HTMLElement | null = null;

/** To the agent, and from there back to the file. */
export function goToAgent() {
  const box = document.querySelector<HTMLElement>(`[${BOX}]`);
  if (box && box === document.activeElement) {
    openFileActions.setPanel(null);
    cameFrom?.focus({ preventScroll: true });
    return;
  }
  cameFrom = document.activeElement as HTMLElement | null;
  if (box) box.focus();
  else openFileActions.setPanel("agent");
}

/**
 * What the agent needs of a file that is open, also while its panel is closed: the key
 * that opens it, and carrying out what it decided.
 *
 * In a page with text selected the page itself takes the key, and asks right there.
 */
export function useAgentHere(file: HqFile) {
  useSteps(file);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isKey =
        e.key.toLowerCase() === "j" &&
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey;
      // Someone else took it already, such as a page, or this in the panel.
      if (!isKey || e.defaultPrevented) return;
      e.preventDefault();
      goToAgent();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
