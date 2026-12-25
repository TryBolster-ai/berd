import { create } from "zustand";
import { persist } from "zustand/middleware";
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
  /** The conversation with the agent. Empty until it began. */
  sessionId: string;
  harness: string;
  /** What the person asked and no agent has heard yet, because a step before that went
      wrong or HQ was closed. It is offered again, so nothing has to be typed twice. */
  unsent?: string;
  /** The version that is on GitHub. What came after it is on this computer only, which is
      said before the folder is taken away. */
  sent?: string;
  /** What the person typed for the pull request, until it was sent. It is kept here because
      HQ starts again for an update, and what was typed was gone then. */
  words?: Words;
  /** Files that run commands by themselves and that the person looked at, one entry for each
      version of each file (`versionOf`). A version nobody looked at is asked about again. */
  agreedTo?: string[];
}

interface CodeState {
  repoFolders: Record<string, string>;
  /** By the id of the change. */
  work: Record<string, LocalWork>;
  /** What the person picked when they last started something. */
  last: HowItWorks | null;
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

/** Which change a conversation is about, or null for one that is not about any, such as a
    chat of classic Berd. */
export function workOfSession(sessionId: string) {
  const found = Object.entries(useLocalWork.getState().work).find(
    ([, work]) => work.sessionId === sessionId,
  );
  return found ? { changeId: found[0], ...found[1] } : null;
}
