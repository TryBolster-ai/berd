import { create } from "zustand";
import {
  getStoredAuthToken,
  resolveControlPlaneBaseUrl,
} from "@/features/bolster-hq/platform/bridge";
import type { Change } from "@/features/bolster-hq/products/types";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { pullBaseBranch } from "@/shared/api/git";
import { hqPullLatestWorkspace } from "@/shared/api/hqWorkspace";
import { agentStateOf } from "./agents/agentState";
import { wordsOf } from "./failure";
import { workOn } from "./localWork";
import { syncWorkWithMain } from "./syncWork";
import { isManagedWork } from "./workFolder";

const isUnknownShellCommand = (err: unknown) =>
  /command .* not found|unknown command/i.test(wordsOf(err));

export interface PullLatestOutcome {
  updated: boolean;
  baseBranch: string;
  baseSha: string;
  updatedFiles: number;
  mergedFiles: number;
  conflicts: string[];
}

export interface PullNotice {
  busy?: boolean;
  detail?: string;
  result?: PullLatestOutcome;
  failure?: string;
}

/** Per-change progress and result for pulling the latest base branch into a workspace. */
export const usePulling = create<Record<string, PullNotice>>(() => ({}));

const setPullNotice = (changeId: string, patch: PullNotice) =>
  usePulling.setState((state) => ({
    [changeId]: { ...state[changeId], ...patch },
  }));

export function clearPullNotice(changeId: string) {
  usePulling.setState(({ [changeId]: _gone, ...rest }) => rest, true);
}

const underWay = new Map<string, Promise<PullLatestOutcome | null>>();

/**
 * Pulls the newest commits from `baseBranch` into the change's local workspace (managed
 * zero-Git HQ workspace or legacy local Git worktree) while preserving local edits and
 * reporting any conflicting files.
 */
export function pullLatestFromBase(
  change: Change,
  baseBranch: string,
): Promise<PullLatestOutcome | null> {
  const existing = underWay.get(change.id);
  if (existing) return existing;

  const { id } = change;
  setPullNotice(id, {
    busy: true,
    detail: `Checking latest ${baseBranch}…`,
    result: undefined,
    failure: undefined,
  });

  const task = runPull(change, baseBranch)
    .then(
      (result) => {
        setPullNotice(id, {
          busy: false,
          detail: undefined,
          result,
          failure: undefined,
        });
        return result;
      },
      (error) => {
        setPullNotice(id, {
          busy: false,
          detail: undefined,
          result: undefined,
          failure: wordsOf(error),
        });
        return null;
      },
    )
    .finally(() => {
      underWay.delete(id);
    });

  underWay.set(id, task);
  return task;
}

async function runPull(
  change: Change,
  baseBranch: string,
): Promise<PullLatestOutcome> {
  const work = workOn(change.id);
  if (!work?.folder) {
    throw new Error("This change is not on this computer");
  }
  if ((agentStateOf(work.sessionId) ?? "idle") !== "idle") {
    throw new Error("The agent is still at it. Wait for it, or stop it first");
  }

  if (isManagedWork(work)) {
    const serverUrl = resolveControlPlaneBaseUrl(
      useBolsterHqStore.getState().controlPlaneUrl,
    );
    try {
      const result = await hqPullLatestWorkspace(
        {
          changeId: change.id,
          path: work.folder,
          serverUrl,
          authToken: getStoredAuthToken(),
        },
        (detail) => {
          setPullNotice(change.id, { busy: true, detail });
        },
      );
      return {
        updated: result.updated,
        baseBranch,
        baseSha: result.baseSha,
        updatedFiles: result.updatedFiles,
        mergedFiles: result.mergedFiles,
        conflicts: result.conflicts,
      };
    } catch (err) {
      if (!isUnknownShellCommand(err)) throw err;
      const synced = await syncWorkWithMain(change, baseBranch);
      return {
        updated: !synced.upToDate,
        baseBranch,
        baseSha: synced.baseSha,
        updatedFiles: synced.upstreamFilesChanged,
        mergedFiles: 0,
        conflicts: synced.conflicts,
      };
    }
  }

  const result = await pullBaseBranch(work.folder, baseBranch);
  return {
    updated: result.updated,
    baseBranch,
    baseSha: result.baseSha,
    updatedFiles: 0,
    mergedFiles: 0,
    conflicts: result.conflicts,
  };
}

export function conflictPrompt(baseBranch: string, conflicts: string[]) {
  return [
    `Resolve the merge conflicts from pulling latest ${baseBranch} in:`,
    ...conflicts.map((path) => `- ${path}`),
    "",
    "Keep both our change's behavior and the upstream changes, remove any conflict markers, and run the relevant checks.",
  ].join("\n");
}

export function pullSummaryText(result: PullLatestOutcome): string {
  if (!result.updated) {
    return `Already up to date with ${result.baseBranch}.`;
  }
  const parts: string[] = [];
  if (result.updatedFiles > 0) {
    parts.push(
      `${result.updatedFiles} ${result.updatedFiles === 1 ? "file" : "files"} updated`,
    );
  }
  if (result.mergedFiles > 0) {
    parts.push(
      `${result.mergedFiles} ${result.mergedFiles === 1 ? "file" : "files"} merged`,
    );
  }
  return parts.length
    ? `Pulled latest from ${result.baseBranch} (${parts.join(", ")}).`
    : `Pulled latest from ${result.baseBranch}.`;
}
