import { getGitState, getOriginUrl } from "@/shared/api/git";
import { getHomeDir, pathExists } from "@/shared/api/system";

/* Finds the person's own copy of a repo. HQ makes a folder beside it for each change, so
   two of them can go on at once and what the person has open in their copy stays as it is.
   It never copies a repo to the computer itself. */

/** Where people keep their code, below their own folder. Documents and the desktop are left
    out: macOS asks the person for leave as soon as an app looks there, and nobody would know
    what that question is about. */
const USUAL_PLACES = [
  "repos",
  "code",
  "projects",
  "Projects",
  "src",
  "dev",
  "Developer",
  "git",
  "GitHub",
  "github",
  "workspace",
  "",
];

/** "owner/name" out of what Git calls the address of a repo on GitHub, or null for one that
    is somewhere else. */
export function repoOfOrigin(origin: string): string | null {
  const [, host, path] =
    // https://github.com/owner/name.git and ssh://git@ssh.github.com:443/owner/name.git
    /^[a-z+]+:\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(origin) ??
    // git@github.com:owner/name.git
    /^(?:[^@/]*@)?([^/:]+):(.+)$/.exec(origin) ??
    [];
  if (!host || !isGitHub(host)) return null;
  const name = path.replace(/\/+$/, "").replace(/\.git$/i, "");
  return /^[^/]+\/[^/]+$/.test(name) ? name : null;
}

/** People who sign in to GitHub with two accounts give it a second name on their computer,
    such as `github.com-work`. */
const isGitHub = (host: string) =>
  /^((www|ssh)\.)?github\.com$|^github(\.com)?-[\w-]+$/i.test(host);

export const isRepo = (origin: string | null, repo: string) =>
  origin !== null && repoOfOrigin(origin)?.toLowerCase() === repo.toLowerCase();

/** The copy that a folder belongs to: people also pick a folder inside it, or one that was
    made beside it. Throws a sentence for the person when it is another repo or none. */
export async function repoFolderAt(
  folder: string,
  repo: string,
): Promise<string> {
  const { isGitRepo, mainWorktreePath } = await getGitState(folder);
  if (!isGitRepo)
    throw new Error(
      `This folder holds no copy of ${repo}. Pick the one that does`,
    );
  const origin = await getOriginUrl(folder);
  if (!isRepo(origin, repo)) {
    const other = origin && repoOfOrigin(origin);
    throw new Error(
      other
        ? `This folder belongs to ${other} and not to ${repo}. Pick another one`
        : `This folder is not from ${repo} on GitHub. Pick another one`,
    );
  }
  return mainWorktreePath ?? folder;
}

/** A copy that is where people mostly have it, or null. Only one that really belongs to the
    repo, because a folder with the same name can be anything. */
export async function findRepoFolder(repo: string): Promise<string | null> {
  const name = repo.split("/")[1];
  const home = await getHomeDir();
  for (const place of USUAL_PLACES) {
    const folder = [home, place, name].filter(Boolean).join("/");
    if (!(await pathExists(folder))) continue;
    const found = await repoFolderAt(folder, repo).catch(() => null);
    if (found) return found;
  }
  return null;
}

/** Lets the person pick it. null when they closed the window without doing so. */
export async function pickRepoFolder(repo: string): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    directory: true,
    multiple: false,
    title: `Where is ${repo} on this computer?`,
  });
  return typeof picked === "string" ? repoFolderAt(picked, repo) : null;
}
