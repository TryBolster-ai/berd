import { useEffect } from "react";
import { marketingApi } from "../api";
import type { AdCreative, MarketingHub } from "../types";

const isTyping = () =>
  Boolean(
    document.activeElement?.closest(
      "input, textarea, select, [contenteditable], [role=dialog], [role=listbox]",
    ),
  );

/** Going through the list without the mouse: up and down, A for the next stage, X to
    kill. Not while somebody writes or a dialog is open. */
export function useTriageKeys({
  hub,
  creatives,
  openId,
  onOpen,
}: {
  hub: MarketingHub;
  creatives: AdCreative[];
  openId: string | null;
  onOpen: (id: string) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (isTyping() || !creatives.length) return;
      const now = creatives.findIndex((c) => c.id === openId);
      const go = (to: number) =>
        onOpen(creatives[(to + creatives.length) % creatives.length].id);
      const act = (action: "approve" | "kill") =>
        openId && void marketingApi.bulkCreatives(hub.id, [openId], action);
      const keys: Record<string, () => unknown> = {
        ArrowDown: () => go(now + 1),
        j: () => go(now + 1),
        ArrowUp: () => go(Math.max(now, 0) - 1),
        k: () => go(Math.max(now, 0) - 1),
        a: () => act("approve"),
        x: () => act("kill"),
      };
      if (!Object.hasOwn(keys, e.key)) return;
      e.preventDefault();
      keys[e.key]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hub.id, creatives, openId, onOpen]);
}
