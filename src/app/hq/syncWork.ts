import {
  getStoredAuthToken,
  resolveControlPlaneBaseUrl,
} from "@/features/bolster-hq/platform/bridge";
import type { Change } from "@/features/bolster-hq/products/types";
import { productApi } from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import {
  hqCollectWorkspaceSend,
  hqPrepareWorkspace,
  hqRemoveWorkspace,
} from "@/shared/api/hqWorkspace";
import { changeWork, workOn } from "./localWork";
import { isManagedWork } from "./workFolder";

export interface SyncResult {
  upToDate: boolean;
  synced: boolean;
  baseSha: string;
  branchSha: string;
  upstreamFilesChanged: number;
  conflicts: string[];
}

/**
 * Pulls the latest commits from `baseBranch` (e.g. `main`) into a managed zero-Git
 * Bolster HQ workspace. Local edits are 3-way merged on top of the newest base tree on the
 * server and re-materialized locally so both `base/` and `work/` reflect the newest code.
 */
export async function syncWorkWithMain(
  change: Change,
  baseBranch: string,
): Promise<SyncResult> {
  const work = workOn(change.id);
  if (!work?.folder) {
    throw new Error("Workspace folder is not ready yet.");
  }
  if (!isManagedWork(work)) {
    throw new Error(
      `This change uses a local Git clone (${work.repoFolder}). Pull ${baseBranch} directly with Git in its terminal.`,
    );
  }
  if (!change.branch) {
    throw new Error("This change does not have a branch yet.");
  }

  const payload = await hqCollectWorkspaceSend(work.folder);
  const res = await productApi.syncWork(change, {
    claim: work.claim,
    baseSha: payload.baseSha,
    parentSha: payload.parentSha,
    workspaceFiles: payload.files,
  });
  if (res.upToDate || !res.synced) {
    return res;
  }

  const serverUrl = resolveControlPlaneBaseUrl(
    useBolsterHqStore.getState().controlPlaneUrl,
  );
  const authToken = getStoredAuthToken() ?? "";
  await hqRemoveWorkspace(change.id, work.folder);
  const prepared = await hqPrepareWorkspace({
    changeId: change.id,
    serverUrl,
    authToken,
    repo: work.repo,
    branch: change.branch,
    baseBranch,
    isPushed: true,
  });
  changeWork(change.id, {
    folder: prepared.folder,
    sent: undefined,
  });
  return res;
}
