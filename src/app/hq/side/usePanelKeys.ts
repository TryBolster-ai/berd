import { useEffect } from "react";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import type { HqKey } from "@/shared/api/browser";
import { getPlatform } from "@/shared/lib/platform";
import { onPageWish } from "../browser/pages";
import { goToMessage } from "./toMessage";
import { showEmptyPage } from "./showPage";
import { closeSide, closeTab, showTab, sideOf } from "./side";
import { openedIn, pageTab } from "./tabs";

type PanelKey = Extract<HqKey, "panel" | "browser" | "close" | "message">;

/** Cmd, or Ctrl on keyboards without it. Not Ctrl on a Mac, as elsewhere in HQ: Ctrl+W and
    Ctrl+\ belong to the terminal in the conversation. */
const isHeld = (e: KeyboardEvent) =>
  getPlatform() === "mac" ? e.metaKey && !e.ctrlKey : e.ctrlKey;

function keyOf(e: KeyboardEvent): PanelKey | null {
  if (!isHeld(e) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (e.shiftKey)
    return key === "b" ? "browser" : key === "m" ? "message" : null;
  return key === "w" ? "close" : key === "\\" ? "panel" : null;
}

const press: Record<PanelKey, (changeId: string) => void> = {
  panel(changeId) {
    const { isOpen, front } = sideOf(changeId);
    if (isOpen) closeSide(changeId, "person");
    else showTab(changeId, front);
  },
  browser(changeId) {
    const { isOpen, front, seen } = sideOf(changeId);
    if (isOpen && isPage(front)) return closeSide(changeId, "person");
    const last = seen.findLast(isPage);
    if (last) showTab(changeId, last);
    else showEmptyPage(changeId);
  },
  /** The three that are always there have no ✕, so there it closes the panel. */
  close(changeId) {
    const { isOpen, front } = sideOf(changeId);
    if (!isOpen) return;
    if (openedIn(front)) closeTab(changeId, front);
    else closeSide(changeId, "person");
  },
  message: goToMessage,
};

const isPage = (tab: string) => tab.startsWith("page:");

/** What is open over the page is what the person is at, and the panel behind it stays as it
    is. */
const isDialogOpen = () =>
  document.querySelector("[role=dialog], [role=alertdialog]") !== null;

/** HQ's keys for the panel on a coding page, also while a web page has the keyboard: then the
    app tells which one was pressed.

    Cmd+W never closes HQ here, not even with the panel shut. It used to close the window. That
    was the last one, so HQ ended with every agent at work, and pressing it once too often is
    what people do when they close tabs. */
export function usePanelKeys(changeId: string) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = keyOf(e);
      if (!key) return;
      // First of all and used up, because HQ has other things on two of them: its older
      // panel, which is not here, and the sidebar.
      e.preventDefault();
      // Held down, it would close every tab.
      if (!e.repeat && !isDialogOpen()) press[key](changeId);
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [changeId]);

  useEffect(
    () =>
      onPageWish(({ is, page }) => {
        if (page.changeId !== changeId) return;
        if (is === "opened") showTab(changeId, pageTab(page.id));
        else if (is === "search")
          useBolsterHqStore.getState().setCommandPaletteOpen(true);
        else if (is !== "address") press[is](changeId);
      }),
    [changeId],
  );
}
