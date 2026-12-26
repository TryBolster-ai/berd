import { create } from "zustand";
import type {
  Change,
  DeployTargetChoice,
} from "@/features/bolster-hq/products/types";
import { productApi } from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { type FileChange, sendBranch } from "@/shared/api/git";
import {
  hqCollectWorkspaceSend,
  hqMarkWorkspaceSent,
} from "@/shared/api/hqWorkspace";
import { agentStateOf } from "./agents/agentState";
import { PEOPLE_READ } from "./agents/whatPeopleRead";
import { goneOn, wordsOf } from "./failure";
import { leakIn, oftenSecret } from "./leak";
import { changeWork, type LocalWork, type Words, workOn } from "./localWork";
import { changesIn, isManagedWork } from "./workFolder";

export type { Words } from "./localWork";

export type SendStep = "checking" | "sending" | "opening";

interface Parcel {
  /** Only while it is on its way. */
  step?: SendStep;
  /** Why it did not go, until it is tried again. */
  failure?: string;
  /** This computer no longer has the change: somebody else goes on with it, or this person
      on another computer, or it was stopped or dropped. Nothing that the agent could do
      helps then. */
  isLost?: boolean;
}

/** What is about to be sent, by the id of the change. A project can run its own checks
    first, so it may take minutes, and goes on while the person looks at something else. When
    they come back it still says what became of it. */
export const useParcels = create<Record<string, Parcel>>(() => ({}));

const editParcel = (changeId: string, patch: Parcel) =>
  useParcels.setState((s) => ({ [changeId]: { ...s[changeId], ...patch } }));

const forgetParcel = (changeId: string) =>
  useParcels.setState(({ [changeId]: _gone, ...others }) => others, true);

/** For a change that goes on here. What kept it from being sent the last time says nothing
    any more, and what the agent has to put right was handed to it. */
export function forgetFailure(changeId: string) {
  if (useParcels.getState()[changeId]?.failure) forgetParcel(changeId);
}

/** Whether anything is on its way at the moment. */
export const isSending = (parcels: Record<string, Parcel>) =>
  Object.values(parcels).some(({ step }) => step);

const underWay = new Map<string, Promise<boolean>>();

/**
 * Sends what was coded here: the branch goes to GitHub with the person's own sign-in there,
 * and HQ's server makes a pull request of it. Nobody has it then. It is tested, and a person
 * merges it.
 *
 * Refused while the agent is at it, because half of a step would go along. A second press
 * waits for the first one. After a failure it can be pressed again: what is there already is
 * not sent twice, and the words are kept until then.
 *
 * When the server says that this computer no longer has the change, it is given up here, so
 * that the page offers to take it back. Every further press used to say the same.
 *
 * @param lookedAt files whose name says that they hold passwords, which the person looked
 *   at and wants to send all the same
 * @returns whether it was sent. When not, `useParcels` says why
 */
export type MergeChoice = boolean | "whenReady" | "now";

export interface SendUxOptions {
  uxTest?: boolean;
  autoHeal?: boolean;
  onUxReviewPrompt?: (prompt: string) => void;
}

export function sendWork(
  change: Change,
  words: Words,
  baseBranch: string,
  lookedAt: string[] = [],
  mergeChoice: MergeChoice = false,
  deployTarget?: DeployTargetChoice,
  uxOptions?: SendUxOptions,
): Promise<boolean> {
  const before = underWay.get(change.id);
  if (before) return before;
  const { id } = change;
  changeWork(id, { words });
  editParcel(id, { failure: undefined, isLost: undefined });
  const sent = send(
    change,
    words,
    baseBranch,
    lookedAt,
    mergeChoice,
    deployTarget,
    uxOptions,
  )
    .then(
      () => {
        changeWork(id, { words: undefined });
        forgetParcel(id);
        return true;
      },
      (error) => {
        const isLost = goneOn(error) === "lost" || !isMine(change);
        if (isLost) changeWork(id, { claim: "" });
        editParcel(id, { step: undefined, failure: wordsOf(error), isLost });
        return false;
      },
    )
    .finally(() => underWay.delete(id));
  underWay.set(id, sent);
  return sent;
}

async function send(
  change: Change,
  words: Words,
  baseBranch: string,
  lookedAt: string[],
  mergeChoice: MergeChoice,
  deployTarget?: DeployTargetChoice,
  uxOptions?: SendUxOptions,
) {
  const mergeWhenReady = mergeChoice === true || mergeChoice === "whenReady";
  const mergeNow = mergeChoice === "now";
  const work = workOn(change.id);
  if (!work?.folder) throw new Error("This change is not on this computer");
  if ((agentStateOf(work.sessionId) ?? "idle") !== "idle")
    throw new Error("The agent is still at it. Wait for it, or stop it first");

  const at = (step: SendStep) => editParcel(change.id, { step });
  at("checking");
  mayBeRead(await changesIn(work, baseBranch), lookedAt);
  const claim = await claimFor(change, work);

  at("sending");
  if (isManagedWork(work)) {
    const payload = await hqCollectWorkspaceSend(work.folder);
    at("opening");
    const reply = await productApi.sendCode(change, {
      claim,
      baseSha: payload.baseSha,
      parentSha: payload.parentSha,
      workspaceFiles: payload.files,
      ...words,
      ...(mergeWhenReady ? { mergeWhenReady: true } : {}),
      ...(mergeNow ? { mergeNow: true } : {}),
      ...(deployTarget ? { deployTarget } : {}),
      ...(uxOptions?.uxTest !== undefined ? { uxTest: uxOptions.uxTest } : {}),
      ...(uxOptions?.autoHeal !== undefined
        ? { autoHeal: uxOptions.autoHeal }
        : {}),
    });
    changeWork(change.id, {
      ...(reply.sha ? { sent: reply.sha } : {}),
      ...(reply.deployedBranch ? { deployedBranch: reply.deployedBranch } : {}),
      ...(reply.deployedTarget ? { deployedTarget: reply.deployedTarget } : {}),
      ...(reply.deployedUrl ? { deployedUrl: reply.deployedUrl } : {}),
    });
    if (reply.sha) {
      await hqMarkWorkspaceSent(work.folder, work.branch, reply.sha);
    }
    if (reply.uxReviewPrompt && uxOptions?.onUxReviewPrompt) {
      uxOptions.onUxReviewPrompt(reply.uxReviewPrompt);
    }
    return;
  }

  const { sha } = await sendBranch(
    work.folder,
    work.branch,
    `origin/${baseBranch}`,
    `${words.title}\n\n${words.what}`,
  );
  changeWork(change.id, { sent: sha });

  at("opening");
  const reply = await productApi.sendCode(change, {
    claim,
    sha,
    ...words,
    ...(mergeWhenReady ? { mergeWhenReady: true } : {}),
    ...(mergeNow ? { mergeNow: true } : {}),
    ...(deployTarget ? { deployTarget } : {}),
    ...(uxOptions?.uxTest !== undefined ? { uxTest: uxOptions.uxTest } : {}),
    ...(uxOptions?.autoHeal !== undefined
      ? { autoHeal: uxOptions.autoHeal }
      : {}),
  });
  if (reply.deployedBranch || reply.deployedTarget || reply.deployedUrl) {
    changeWork(change.id, {
      ...(reply.deployedBranch ? { deployedBranch: reply.deployedBranch } : {}),
      ...(reply.deployedTarget ? { deployedTarget: reply.deployedTarget } : {}),
      ...(reply.deployedUrl ? { deployedUrl: reply.deployedUrl } : {}),
    });
  }
  if (reply.uxReviewPrompt && uxOptions?.onUxReviewPrompt) {
    uxOptions.onUxReviewPrompt(reply.uxReviewPrompt);
  }
}

function mayBeRead(files: FileChange[], lookedAt: string[]) {
  if (!files.length)
    throw new Error("Nothing is different yet, so there is nothing to send");
  const leak = leakIn(files);
  if (leak)
    throw new Error(
      `There is a key or password in ${leak}. Nothing was sent. Have it taken out first`,
    );
  const unseen = oftenSecret(files).find((path) => !lookedAt.includes(path));
  if (unseen)
    throw new Error(
      `${unseen} looks like a file with passwords. Nothing was sent. Look at it first`,
    );
}

const isMine = ({ coder }: Change) =>
  coder?.personId === useBolsterHqStore.getState().currentUserId;

/** What proves that this computer has the change, asked for before anything goes to GitHub:
    a branch that somebody else goes on with must not get this in between.

    After it was sent it is nobody's, so what was changed since then is sent by taking it
    again. Never from somebody else, which is a button of its own. */
async function claimFor(change: Change, { claim, harness }: LocalWork) {
  if (!isMine(change))
    throw new Error("Somebody else has this change now. Take it over first");
  if (change.status === "coding") {
    await productApi.codeStep(change.id, { claim, text: PEOPLE_READ.idle });
    return claim;
  }
  const again = await productApi.codeChange(change, { harness });
  changeWork(change.id, { claim: again.claim });
  return again.claim;
}
