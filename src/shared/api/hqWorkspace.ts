import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { FileChange, FileLike } from "./git";

export interface HqPreparedWorkspace {
  folder: string;
  baseSha: string;
  parentSha: string;
  sentSha: string | null;
}

export interface HqSendFile {
  path: string;
  action: "upsert" | "delete";
  encoding?: "utf8" | "base64";
  content?: string;
  executable?: boolean;
}

export interface HqWorkspaceSendPayload {
  baseSha: string;
  parentSha: string;
  files: HqSendFile[];
}

export interface HqPullWorkspaceResult {
  updated: boolean;
  previousBaseSha: string;
  baseSha: string;
  updatedFiles: number;
  mergedFiles: number;
  conflicts: string[];
}

export async function hqPrepareWorkspace(
  params: {
    changeId: string;
    serverUrl: string;
    authToken: string;
    repo: string;
    branch: string;
    baseBranch: string;
    isPushed: boolean;
  },
  onProgress?: (detail: string) => void,
): Promise<HqPreparedWorkspace> {
  let unlisten: (() => void) | undefined;
  if (onProgress) {
    try {
      unlisten = await listen<{ changeId?: string; detail?: string }>(
        "hq-workspace-progress",
        (event) => {
          if (
            event.payload?.changeId === params.changeId &&
            event.payload.detail
          ) {
            onProgress(event.payload.detail);
          }
        },
      );
    } catch {
      // Non-Tauri test environments may not expose an event bus.
    }
  }
  try {
    return await invoke<HqPreparedWorkspace>("hq_prepare_workspace", params);
  } finally {
    unlisten?.();
  }
}

export async function isHqManagedWorkspace(folder: string): Promise<boolean> {
  if (!folder) return false;
  try {
    return await invoke<boolean>("is_hq_managed_workspace", { path: folder });
  } catch {
    return false;
  }
}

export async function hqWorkspaceChanges(
  folder: string,
  sinceSent = false,
): Promise<FileChange[]> {
  return invoke<FileChange[]>("hq_workspace_changes", {
    path: folder,
    againstSent: sinceSent,
  });
}

export async function hqWorkspaceChangesLike(
  folder: string,
  like: RegExp,
): Promise<FileLike[]> {
  return invoke<FileLike[]>("hq_workspace_changes_like", {
    path: folder,
    like: like.ignoreCase ? `(?i)${like.source}` : like.source,
  });
}

export async function hqCollectWorkspaceSend(
  folder: string,
): Promise<HqWorkspaceSendPayload> {
  return invoke<HqWorkspaceSendPayload>("hq_collect_workspace_send", {
    path: folder,
  });
}

export async function hqMarkWorkspaceSent(
  folder: string,
  branch: string,
  sha: string,
): Promise<void> {
  await invoke<void>("hq_mark_workspace_sent", {
    path: folder,
    branch,
    sha,
  });
}

export async function hqPullLatestWorkspace(
  params: {
    changeId: string;
    path: string;
    serverUrl: string;
    authToken: string;
  },
  onProgress?: (detail: string) => void,
): Promise<HqPullWorkspaceResult> {
  let unlisten: (() => void) | undefined;
  if (onProgress) {
    try {
      unlisten = await listen<{ changeId?: string; detail?: string }>(
        "hq-workspace-progress",
        (event) => {
          if (
            event.payload?.changeId === params.changeId &&
            event.payload.detail
          ) {
            onProgress(event.payload.detail);
          }
        },
      );
    } catch {
      // Non-Tauri test environments may not expose an event bus.
    }
  }
  try {
    return await invoke<HqPullWorkspaceResult>(
      "hq_pull_latest_workspace",
      params,
    );
  } finally {
    unlisten?.();
  }
}

export async function hqRemoveWorkspace(
  changeId: string,
  folder?: string,
): Promise<void> {
  await invoke<void>("hq_remove_workspace", {
    changeId,
    folder: folder || null,
  });
}
