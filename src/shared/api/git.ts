import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ChangedFile,
  CreatedWorktree,
  GitState,
} from "@/shared/types/git";

export const GIT_STATE_CHANGED_EVENT = "berd:git-state-changed";

export interface GitStateChangedPayload {
  operation: string;
  path: string;
  affectedPaths: string[];
  branch: string | null;
}

export function listenGitStateChanged(
  handler: (payload: GitStateChangedPayload) => void,
): Promise<UnlistenFn> {
  if (!window.__TAURI_INTERNALS__) {
    return Promise.resolve(() => {});
  }

  return listen<GitStateChangedPayload>(GIT_STATE_CHANGED_EVENT, (event) => {
    handler(event.payload);
  });
}

export async function getGitState(path: string): Promise<GitState> {
  return invoke<GitState>("get_git_state", { path });
}

export async function switchBranch(
  path: string,
  branch: string,
): Promise<void> {
  return invoke("git_switch_branch", { path, branch });
}

export async function stashChanges(path: string): Promise<void> {
  return invoke("git_stash", { path });
}

export async function initRepo(path: string): Promise<void> {
  return invoke("git_init", { path });
}

export async function fetchRepo(path: string): Promise<void> {
  return invoke("git_fetch", { path });
}

export async function pullRepo(path: string): Promise<void> {
  return invoke("git_pull", { path });
}

export async function createBranch(
  path: string,
  name: string,
  baseBranch: string,
): Promise<void> {
  return invoke("git_create_branch", { path, name, baseBranch });
}

export async function countBranchCommitsNotInBase(
  path: string,
  branch: string,
  baseBranch: string,
): Promise<number> {
  return invoke<number>("git_count_branch_commits_not_in_base", {
    path,
    branch,
    baseBranch,
  });
}

export async function hasIgnoredFiles(path: string): Promise<boolean> {
  return invoke<boolean>("git_has_ignored_files", { path });
}

export async function deleteBranch(
  path: string,
  branch: string,
  force = false,
  switchToBranch?: string,
): Promise<void> {
  return invoke("git_delete_branch", {
    path,
    branch,
    force,
    switchToBranch,
  });
}

export async function getChangedFiles(path: string): Promise<ChangedFile[]> {
  return invoke<ChangedFile[]>("get_changed_files", { path });
}

export async function createWorktree(
  path: string,
  name: string,
  branch: string,
  createBranch: boolean,
  baseBranch?: string,
): Promise<CreatedWorktree> {
  return invoke("git_create_worktree", {
    path,
    name,
    branch,
    createBranch,
    baseBranch,
  });
}

export async function removeWorktree(
  path: string,
  worktreePath: string,
  force = false,
): Promise<void> {
  return invoke("git_remove_worktree", { path, worktreePath, force });
}

/** Brings a work folder and the person's copy of the repo together again after that copy was
    moved to `repoPath`. Until then Git takes the folder for no repo at all. Changes no file
    in it, and fails for another copy, which does not know the folder. */
export async function repairWorktree(
  repoPath: string,
  folder: string,
): Promise<void> {
  return invoke("git_repair_worktree", {
    path: repoPath,
    worktreePath: folder,
  });
}

/** Where `origin` is, for example `git@github.com:owner/name.git`, or null when the folder
    has none. A name or password in front of a web address is left out. */
export async function getOriginUrl(path: string): Promise<string | null> {
  return invoke<string | null>("get_git_origin_url", { path });
}

export interface FileChange {
  /** Of a renamed file the new name. */
  path: string;
  added: number;
  removed: number;
  /** Gone in the end. The numbers do not say so: those of a binary file are always 0. */
  isDeleted: boolean;
  /** From the first `@@` on, as GitHub gives it. Empty when there are no lines to show (a
      binary file, or only another name) or too many: more than 200 KB in this file, or 20 MB
      in all. */
  patch: string;
}

/** Everything this folder changed since it left `base` (such as `origin/main`): committed,
    not committed and new files. What others added to `base` meanwhile is left out. Looking
    changes nothing in the folder. */
export async function getChangesSince(
  path: string,
  base: string,
): Promise<FileChange[]> {
  return invoke<FileChange[]>("get_git_changes_since", { path, base });
}

/** Sends everything in the folder to `origin`, on the branch that is checked out there. It
    must be one of HQ's own (`hq/…`).

    What arrives is one new commit with what `getChangesSince` shows for the same `base`
    (such as `origin/main`), and never what an agent committed on the way and took out again.
    So whoever looked through that has seen all that anybody else can see.

    Never overwrites what somebody else sent, and is safe to repeat. The project's own hooks
    run, so it can take minutes. An error is a sentence for the person. */
export async function sendBranch(
  path: string,
  branch: string,
  base: string,
  message: string,
): Promise<{ sha: string }> {
  return invoke<{ sha: string }>("git_send_branch", {
    path,
    branch,
    base,
    message,
  });
}
