import { create } from "zustand";
import type { DeployTargetKind } from "../products/types";
import { openProduct, useProducts } from "../products/useProducts";
import { useBolsterHqStore } from "./useBolsterHqStore";

export type LocalChangeAttention =
  | "waiting"
  | "cutOff"
  | "finished"
  | "problems"
  | "ready"
  | "working"
  | "idle";

export type LocalCommitState = "in_progress" | "uncommitted" | "committed";

export type LocalCiStatus = "running" | "passed" | "failed";

export interface LocalChangeSummary {
  changeId: string;
  productId: string;
  title: string;
  status: string;
  attention: LocalChangeAttention;
  commitState: LocalCommitState;
  isWorking: boolean;
  ciStatus?: LocalCiStatus;
  ciLabel?: string;
  deployedBranch?: string;
  deployedTarget?: DeployTargetKind;
}

const ATTENTION_PRIORITY: Record<LocalChangeAttention, number> = {
  waiting: 0,
  cutOff: 1,
  finished: 2,
  problems: 3,
  ready: 4,
  working: 5,
  idle: 6,
};

/** Summary of changes being coded on this computer, published by the lazy desktop coding
    host so the sidebar, Cmd+K, shortcuts and update prompt stay lightweight in browsers. */
export const useLocalChangesSummary = create<{
  items: LocalChangeSummary[];
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
}>((set) => ({
  items: [],
  shortcutsOpen: false,
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
}));

export function needsYouNow(attention: LocalChangeAttention): boolean {
  return (
    attention === "waiting" ||
    attention === "cutOff" ||
    attention === "finished" ||
    attention === "problems" ||
    attention === "ready"
  );
}

/** Opens the next change on this computer that waits for the person (or cycles through all
    local changes when none waits), starting after the change currently on screen. */
export function jumpToNextLocalChange(): boolean {
  const { items } = useLocalChangesSummary.getState();
  if (!items.length) return false;
  const urgent = items.filter((item) => needsYouNow(item.attention));
  const pool = (urgent.length ? urgent : items)
    .slice()
    .sort(
      (a, b) =>
        ATTENTION_PRIORITY[a.attention] - ATTENTION_PRIORITY[b.attention],
    );

  const { view } = useBolsterHqStore.getState();
  const { place } = useProducts.getState();
  const currentId =
    view === "product" && place.page === "product" && place.tab === "code"
      ? place.codingId
      : undefined;
  const idx = currentId ? pool.findIndex((c) => c.changeId === currentId) : -1;
  const next = pool[(idx + 1) % pool.length];
  if (!next) return false;
  openProduct(next.productId, { tab: "code", codingId: next.changeId });
  return true;
}
