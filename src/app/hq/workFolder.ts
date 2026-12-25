import type { CodingStart } from "@/features/bolster-hq/products/types";
import {
  createWorktree,
  type FileChange,
  getChangesLike,
  getChangesSince,
  getGitState,
  removeWorktree,
  repairWorktree,
} from "@/shared/api/git";
import { pathExists } from "@/shared/api/system";
import { isSamePath } from "@/shared/lib/pathIdentity";
import { wordsOf } from "./failure";
import { baseOf, type LocalWork, useLocalWork } from "./localWork";

/* The folder an agent works in: one for each change, beside the person's own copy of the
   repo. Git keeps both together, and what the person has open in theirs never changes. */

type Start = Pick<CodingStart, "branch" | "baseBranch" | "isPushed">;
type Place = Pick<LocalWork, "repoFolder" | "folder">;

/**
 * The copy of the repo that counts for a change, and its folder. Both are where they were,
 * unless the person moved their copy: then it is the one they picked since. Git takes a
 * folder for no repo at all once its copy is somewhere else, so it is told where both are
 * now. Before, such a change could neither go on nor be taken off this computer.
 *
 * Throws a sentence for the person when there is no copy any more, or only one that never
 * knew the folder, such as a new one from GitHub. That can lie in the very place of the old
 * one, and used to count as it. So the copy is asked, and not only looked for.
 */
export async function copyOf({
  repo,
  repoFolder,
  folder,
}: Place & Pick<LocalWork, "repo">): Promise<Place> {
  const isThere = await pathExists(repoFolder);
  if (isThere && (!folder || (await knows(repoFolder, folder))))
    return { repoFolder, folder };
  const copy = isThere ? repoFolder : useLocalWork.getState().repoFolders[repo];
  if (!copy || !(await pathExists(copy)))
    throw new Error(
      `Your copy of ${repo} is no longer at ${repoFolder}. Pick it again where you start a new change`,
    );
  const places = folder ? [folder, movedAlong(folder, copy)] : [];
  for (const place of places) {
    if (!(await pathExists(place))) continue;
    await repairWorktree(copy, place).catch(() => {
      throw new Error(
        `The folder ${place} belongs to your old copy of ${repo} and does not work with ${copy}. Take this change off this computer, delete that folder, then start it again`,
      );
    });
    return { repoFolder: copy, folder: place };
  }
  return { repoFolder: copy, folder };
}

/** Whether a copy has the folder on its list. When it cannot say so, nothing is lost: it is
    told of the folder then, which changes nothing where it knew it. */
const knows = (copy: string, folder: string) =>
  getGitState(copy).then(
    ({ worktrees }) => worktrees.some(({ path }) => isSamePath(path, folder)),
    () => false,
  );

/** Where a folder is when everything beside the copy was moved together with it. HQ makes
    them all in one folder beside it. */
const movedAlong = (folder: string, copy: string) =>
  [...copy.split("/").slice(0, -1), ...folder.split("/").slice(-2)].join("/");

/**
 * The folder for a change, made when there is none. One that is there is taken as it is,
 * with everything in it that was never sent.
 *
 * A branch that is on GitHub already is where it begins, or else the newest code. Where the
 * branch is still on this computer it goes on from that, because nobody else may have what
 * is on it.
 */
export async function makeWorkFolder(
  repoFolder: string,
  { branch, baseBranch, isPushed }: Start,
): Promise<string> {
  const { worktrees, localBranches } = await getGitState(repoFolder);
  const there = worktrees.find((folder) => folder.branch === branch);
  if (there?.isMain)
    throw new Error(
      `${branch} is open in ${there.path}. Open another branch there first`,
    );
  if (there && (await pathExists(there.path))) return there.path;
  // Somebody deleted the folder, and Git still holds its place.
  if (there) await removeWorkFolder({ repoFolder, folder: there.path });

  const isHere = localBranches.includes(branch);
  const made = await createWorktree(
    repoFolder,
    branch.split("/").at(-1) ?? branch,
    branch,
    !isHere,
    isHere ? undefined : `origin/${isPushed ? branch : baseBranch}`,
  ).catch(sayWhy);
  return made.path;
}

/**
 * Takes the folder away with everything in it. The branch stays in the person's own copy.
 *
 * One that is gone already is what was asked for. Git refuses then, as soon as it has
 * forgotten the folder or the person's copy was thrown away too, and the change could never
 * be taken off this computer.
 */
export async function removeWorkFolder({
  repoFolder,
  folder,
}: Place): Promise<void> {
  try {
    await removeWorktree(repoFolder, folder, true);
  } catch (error) {
    if (await pathExists(folder)) sayWhy(error);
  }
}

/** Git's own reason, because only that says what is in the way. The command before it is
    left out, and so is Git's name for such a folder, which nobody here has to know. */
function sayWhy(error: unknown): never {
  throw new Error(
    wordsOf(error)
      .replace(/^[\s\S]*\bfatal: /, "")
      .replace(/\bwork(?:ing )?tree\b(?: directory| path)?/gi, (word) =>
        word.startsWith("W") ? "Folder" : "folder",
      ),
  );
}

/** What is different in the folder from the newest code it began with. */
export const changesIn = (work: LocalWork, baseBranch: string) =>
  readIn(work, (folder) => getChangesSince(folder, `origin/${baseBranch}`));

/** What would be gone with the folder. Without a version that was sent, that is all of it. */
export const neverSent = (work: LocalWork, baseBranch: string) =>
  readIn(work, (folder) =>
    getChangesSince(folder, work.sent ?? `origin/${baseBranch}`),
  );

/** What is different among the files with such a path, also where Git ignores them. */
export const filesLike = (work: LocalWork, like: RegExp) =>
  readIn(work, (folder) =>
    getChangesLike(folder, `origin/${baseOf(work)}`, like),
  );

/** Git cannot read the folder after the person moved their copy of the repo. Then it is put
    right and read again. Otherwise the page would only say that it is no repo, and nothing
    in it could be sent. */
async function readIn<T>(
  work: LocalWork,
  read: (folder: string) => Promise<T>,
): Promise<T> {
  try {
    return await read(work.folder);
  } catch (error) {
    const { repoFolder, folder } = await copyOf(work);
    if (repoFolder === work.repoFolder) throw error;
    return read(folder);
  }
}

export const linesOf = (files: FileChange[]) => ({
  added: files.reduce((sum, file) => sum + file.added, 0),
  removed: files.reduce((sum, file) => sum + file.removed, 0),
});
