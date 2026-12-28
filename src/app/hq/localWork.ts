import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DeployTargetKind } from "@/features/bolster-hq/products/types";
import type { AgentStart } from "@/shared/api/agentStartGuard";
import { canonicalizeAuthorizedWorkspaceDirectory } from "@/shared/api/pathResolver";
import { isPathWithin } from "@/shared/lib/pathIdentity";
import type { HowItWorks } from "./agents/howItWorks";

/** The words that go with a change. Everybody who can read the repo reads them. */
export interface Words {
  title: string;
  /** What people get from it. */
  what: string;
  tryIt: string;
}

/** A change that is coded here, as far as only this computer knows it. The rest, such as
    its title and how far it is, comes from the server. */
export interface LocalWork {
  productId: string;
  /** Proves to the server that this computer has the change. Empty once somebody else has
      it: the folder and the conversation stay all the same. */
  claim: string;
  /** "owner/name" */
  repo: string;
  /** The person's own copy of the repo. Nothing in it is changed. */
  repoFolder: string;
  /** Where the agent works, beside that copy. Empty until it is made. */
  folder: string;
  branch: string;
  /** What it was started from, for a look at the folder where nothing else of the change is
      known, such as before an agent starts. Missing in what was kept before that look. */
  baseBranch?: string;
  /** The conversation with the agent. Empty until it began. */
  sessionId: string;
  harness: string;
  /** What the person asked and no agent has heard yet, because a step before that went
      wrong or HQ was closed. It is offered again, so nothing has to be typed twice. */
  unsent?: string;
  /** Paths of pictures and files that belong to `unsent`. Kept as paths on disk rather than
      base64 bytes so browser storage never fills up on a screenshot. */
  unsentFiles?: string[];
  /** The version that is on GitHub. What came after it is on this computer only, which is
      said before the folder is taken away. */
  sent?: string;
  /** What the person typed for the pull request, until it was sent. It is kept here because
      HQ starts again for an update, and what was typed was gone then. */
  words?: Words;
  /** Files that run commands by themselves and that the person looked at, one entry for each
      version of each file (`versionOf`). A version nobody looked at is asked about again.
      They are kept as long as the change is on this computer, and gone with its folder. */
  agreedTo?: string[];
  /** An agent was working on this change when HQ last closed or restarted for an update, so
      its turn was cut off and can go on with one click. */
  wasAtIt?: boolean;
  /** Manually archived by the person. Archived sessions are hidden from the Stuff sidebar
      and collapsed under Archived in Build. */
  archivedAt?: string;
  /** Manually unarchived by the person, overriding 10-day post-merge auto-archive. */
  unarchivedAt?: string;
  /** Deployment branch this session was last deployed to (e.g. next, develop, main, release-1001). */
  deployedBranch?: string;
  /** Target kind for the last deployment. */
  deployedTarget?: DeployTargetKind;
  /** Staging/live endpoint URL for the last deployment, if available. */
  deployedUrl?: string;
}

/** Merged sessions auto-archive after this many days unless unarchived manually. */
export const AUTO_ARCHIVE_DAYS = 10;
const AUTO_ARCHIVE_MS = AUTO_ARCHIVE_DAYS * 24 * 60 * 60 * 1000;

/** Whether a product coding session is archived: either explicitly archived by the person,
    or merged/live for at least 10 days (unless manually unarchived). */
export function isSessionArchived(
  work: Pick<LocalWork, "archivedAt" | "unarchivedAt">,
  change?: {
    status?: string;
    mergedAt?: string | null;
    liveAt?: string | null;
  } | null,
  nowMs = Date.now(),
): boolean {
  if (work.archivedAt) return true;
  if (work.unarchivedAt) return false;
  if (change && (change.status === "merged" || change.status === "live")) {
    const doneAt = change.liveAt ?? change.mergedAt;
    if (doneAt) {
      const parsed = Date.parse(doneAt);
      if (Number.isFinite(parsed) && nowMs - parsed >= AUTO_ARCHIVE_MS) {
        return true;
      }
    }
  }
  return false;
}

/** How a person chose to launch from the Deploy dialog, remembered across sessions. */
export type LaunchMode = false | "whenReady" | "now";

interface CodeState {
  repoFolders: Record<string, string>;
  /** By the id of the change. */
  work: Record<string, LocalWork>;
  /** What the person picked when they last started something. */
  last: HowItWorks | null;
  /** Last Deploy launch mode chosen by the person (defaults to Launch now when allowed). */
  launchMode?: LaunchMode;
}

/** What only this computer knows about the changes that are coded on it. The server is not
    told: folders on somebody's computer are nobody else's business. */
export const useLocalWork = create<CodeState>()(
  persist((): CodeState => ({ repoFolders: {}, work: {}, last: null }), {
    name: "bolster-hq:code:v1",
  }),
);

export const workOn = (changeId: string): LocalWork | undefined =>
  useLocalWork.getState().work[changeId];

export const keepRepoFolder = (repo: string, folder: string) =>
  useLocalWork.setState((s) => ({
    repoFolders: { ...s.repoFolders, [repo]: folder },
  }));

export const keepHow = (last: HowItWorks) => useLocalWork.setState({ last });

export const keepLaunchMode = (launchMode: LaunchMode) =>
  useLocalWork.setState({ launchMode });

export const keepWork = (changeId: string, work: LocalWork) =>
  useLocalWork.setState((s) => ({ work: { ...s.work, [changeId]: work } }));

/** Does nothing for work that was taken away meanwhile, so that a slow step does not bring
    half of it back. */
export function changeWork(changeId: string, patch: Partial<LocalWork>) {
  const now = workOn(changeId);
  if (now) keepWork(changeId, { ...now, ...patch });
}

export const forgetWork = (changeId: string) =>
  useLocalWork.setState((s) => {
    const { [changeId]: _gone, ...work } = s.work;
    return { work };
  });

export const archiveWork = (changeId: string) =>
  changeWork(changeId, {
    archivedAt: new Date().toISOString(),
    unarchivedAt: undefined,
  });

export const unarchiveWork = (changeId: string) =>
  changeWork(changeId, {
    archivedAt: undefined,
    unarchivedAt: new Date().toISOString(),
  });

/** The branch that a change counts from. */
export const baseOf = ({ baseBranch }: LocalWork) => baseBranch ?? "main";

/** Which change a conversation is about, or null for one that is not about any, such as a
    chat of classic Berd. */
export const workOfSession = (sessionId: string) =>
  find((work) => work.sessionId === sessionId);

/** The change in whose folder an agent is about to start, or null for any other folder, such
    as the person's own copy of the repo. By the folder and not by the conversation, because
    the agent reads what lies there whoever began to talk.

    In classic Berd people can write the same folder in another way: with other capitals,
    with `..` in it, or through a link. Only the computer knows where a link leads, so it is
    asked for a folder that seems to be none of HQ's. It knows none that is gone, and there
    no agent starts.

    Read anew, because the windows of classic Berd ask too, and each window only knows what
    was kept when it was opened. */
export async function workAt({ workingDir, sessionId }: AgentStart) {
  void useLocalWork.persist.rehydrate();
  if (!workingDir) return sessionId ? workOfSession(sessionId) : null;
  const at = (path: string) => find(({ folder }) => isPathWithin(folder, path));
  const folders = Object.values(useLocalWork.getState().work)
    .map(({ folder }) => folder)
    .filter(Boolean);
  const found = at(workingDir);
  if (found || !folders.length) return found;
  const real = await canonicalizeAuthorizedWorkspaceDirectory({
    path: workingDir,
    allowedRoots: folders,
  }).catch(() => null);
  if (!real) return null;
  return at(real.path) ?? (await throughLinks(real.path));
}

/** The change whose own folder was kept through a link. HQ writes down the real place, but
    a copy that somebody moved is picked again, and people can pick a link to it. */
async function throughLinks(path: string) {
  for (const [changeId, work] of Object.entries(useLocalWork.getState().work)) {
    if (!work.folder) continue;
    const kept = await canonicalizeAuthorizedWorkspaceDirectory({
      path: work.folder,
      allowedRoots: [work.folder],
    }).catch(() => null);
    if (kept && isPathWithin(kept.path, path)) return { changeId, ...work };
  }
  return null;
}

function find(is: (work: LocalWork) => unknown) {
  const found = Object.entries(useLocalWork.getState().work).find(([, work]) =>
    is(work),
  );
  return found ? { changeId: found[0], ...found[1] } : null;
}
