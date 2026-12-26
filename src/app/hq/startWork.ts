import { LONGEST } from "@hq-shared/products/changes.mjs";
import { create } from "zustand";
import { runChatRuntimeStartup } from "@/app/lib/chatRuntimeStartup";
import {
  getStoredAuthToken,
  resolveControlPlaneBaseUrl,
} from "@/features/bolster-hq/platform/bridge";
import type {
  Change,
  CodingStart,
  ProductRepo,
} from "@/features/bolster-hq/products/types";
import { productApi } from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { sendPromptInBackground } from "@/features/chat/lib/backgroundSend";
import { openStoredSession } from "@/features/chat/lib/openStoredSession";
import { setPermissionMode } from "@/features/chat/lib/permissionMode";
import {
  clearSessionLoadWarningNotice,
  loadSessionMessagesAndPrepare,
} from "@/features/chat/lib/sessionActivation";
import { hasConversationMessages } from "@/features/chat/lib/sessionReplayReplacement";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { acpSetSessionConfigOption } from "@/shared/api/acp";
import { isAcpSessionNotFoundError } from "@/shared/api/acpErrors";
import { fetchRepo } from "@/shared/api/git";
import { hqPrepareWorkspace } from "@/shared/api/hqWorkspace";
import { pathExists } from "@/shared/api/system";
import type { ChatAttachmentDraft } from "@/shared/types/messages";
import {
  BOLSTER_HQ,
  type EffortChoice,
  type HowItWorks,
  resolveEffortOptionId,
  targetOf,
} from "./agents/howItWorks";
import { syncHqHarnessAuth } from "./agents/syncHqHarnessAuth";
import { type Failure, failureOf, goneOn } from "./failure";
import {
  changeWork,
  keepHow,
  keepWork,
  type LocalWork,
  workOn,
} from "./localWork";
import { agreeTo, mustBeLookedAt } from "./runsByItself";
import { forgetFailure } from "./sendWork";
import {
  clearUnsentAttachments,
  loadUnsentAttachments,
  stageUnsentAttachments,
} from "./unsentAttachments";
import { copyOf, isManagedWork, makeWorkFolder } from "./workFolder";

/** What a person wants done on this computer. */
export interface Wish {
  productId: string;
  /** The change to go on with, also one that somebody else has. null begins a new one. */
  change: Change | null;
  repo: Pick<ProductRepo, "id" | "repo">;
  repoFolder: string;
  how: HowItWorks;
  /** In the person's own words. The first line is the title of a new change. */
  words: string;
  /** Pictures and files attached to the first message. */
  attachments?: ChatAttachmentDraft[];
  /** The person looked at the files it stopped for (`Failure.runs`). */
  agreed?: boolean;
}

/** The steps before an agent is at it, in their order. */
export const STEPS = ["fetching", "folder", "agent", "handing"] as const;
export type Step = (typeof STEPS)[number];

const WENT_WRONG: Record<Step, string> = {
  fetching: "The newest code did not arrive from GitHub",
  folder: "The folder for it was not made",
  agent: "The agent did not start",
  handing: "The agent did not get it",
};

export interface Preparing {
  words: string;
  step: Step;
  detail?: string;
  failure: Failure | null;
}

/** The changes an agent is not at yet, by their id, with the step each one is at. It goes on
    when the person looks at something else. */
export const usePreparing = create<Record<string, Preparing>>(() => ({}));

const show = (changeId: string, now: Preparing) =>
  usePreparing.setState({ [changeId]: now });
export const stopShowing = (changeId: string) =>
  usePreparing.setState(({ [changeId]: _done, ...others }) => others, true);

export interface Started {
  changeId: string;
  /** Whether an agent got it. When not, `usePreparing` says why, and what was made is kept:
      starting the same change again goes on where this stopped. */
  prepared: Promise<boolean>;
}

const underWay = new Map<string, Promise<Started>>();

/**
 * Begins a change on this computer, goes on with one, or takes one over from somebody else.
 *
 * It comes back as soon as the server said yes, and throws when it did not. Nothing was made
 * then. The rest takes some seconds and can be watched in `usePreparing`.
 *
 * Pressing twice does it once.
 */
export function startWork(wish: Wish): Promise<Started> {
  const key = wish.change?.id ?? `new ${wish.productId}`;
  const before = underWay.get(key);
  if (before) return before;
  const started = ask(wish).then(
    (start) => {
      const { changeId } = start;
      // Another new one can be started now, while this one gets ready.
      underWay.delete(key);
      underWay.set(changeId, started);
      const prepared = prepare(start, wish).finally(() =>
        underWay.delete(changeId),
      );
      return { changeId, prepared };
    },
    (error) => {
      underWay.delete(key);
      throw error;
    },
  );
  underWay.set(key, started);
  return started;
}

/** Done when nothing is being made for a change any more, whether that worked or not. */
export async function whenPrepared(changeId: string): Promise<void> {
  await (await underWay.get(changeId))?.prepared;
}

/** What was asked for, as one line that the others in HQ see. */
export const titleFrom = (words: string) => {
  const line = words.trim().split("\n")[0].trimEnd();
  return line.length > LONGEST.title
    ? `${line.slice(0, LONGEST.title - 1).trimEnd()}…`
    : line;
};

/** The ids of presses of Start that were not answered yet, by what was asked for. */
const attempts = new Map<string, string>();

/** Has the server make a change. The answer can get lost after that, for example when HQ's
    server is updated in that moment. Pressing Start again with the same then gets the change
    that is there. It used to make a second one, and the first seemed to be coded on another
    computer. */
async function begin(
  productId: string,
  input: { title: string; harness: string; repoId: string },
): Promise<CodingStart> {
  const asked = JSON.stringify([productId, input]);
  const attempt = attempts.get(asked) ?? crypto.randomUUID();
  attempts.set(asked, attempt);
  try {
    const start = await productApi.startCode(productId, { ...input, attempt });
    attempts.delete(asked);
    return start;
  } catch (error) {
    if (!goneOn(error)) throw error;
    // Somebody dropped the one that was made, or went on with it. So this is a new wish.
    attempts.delete(asked);
    return begin(productId, input);
  }
}

/** Nothing is made on this computer before HQ's server gave the change to it, and nobody
    loses it to a computer that has no copy of the repo. */
async function ask(wish: Wish): Promise<CodingStart> {
  const { change, how, words, productId, repo } = wish;
  const here = change && workOn(change.id);
  // A folder stays with the copy it was made beside.
  const place = await copyOf({
    repo: repo.repo,
    repoFolder: here?.folder ? here.repoFolder : wish.repoFolder,
    folder: here?.folder ?? "",
  });
  const on = { harness: how.harness, repoId: repo.id };
  const start = change
    ? await productApi.codeChange(change, on)
    : await begin(productId, { title: titleFrom(words), ...on });
  keepHow(how);
  const before = workOn(start.changeId);
  const stagedFiles = await stageUnsentAttachments(
    start.changeId,
    wish.attachments,
  );
  keepWork(start.changeId, {
    ...before,
    ...place,
    productId,
    claim: start.claim,
    repo: start.repo,
    branch: start.branch,
    baseBranch: start.baseBranch,
    // Another agent begins a conversation of its own.
    sessionId: before?.harness === how.harness ? before.sessionId : "",
    harness: how.harness,
    unsent: words,
    unsentFiles: stagedFiles ?? before?.unsentFiles,
    wasAtIt: undefined,
    sent: before?.sent ?? (start.isPushed ? change?.sha : null) ?? undefined,
  });
  forgetFailure(start.changeId);
  return start;
}

/** Each step keeps what it made before the next one begins, so that nothing is left behind
    that HQ does not know of, and none has to be done twice. */
async function prepare(start: CodingStart, wish: Wish): Promise<boolean> {
  const { changeId } = start;
  const { how, words } = wish;
  let step: Step = "fetching";
  const at = (next: Step) => {
    step = next;
    show(changeId, { words, step, failure: null });
    const work = workOn(changeId);
    if (!work) throw new Error("It was taken away from this computer");
    return work;
  };
  try {
    if (wish.agreed)
      await agreeTo(
        changeId,
        usePreparing.getState()[changeId]?.failure?.runs ?? [],
      );
    const fetchingWork = at("fetching");
    if (isManagedWork(fetchingWork)) {
      const serverUrl = resolveControlPlaneBaseUrl(
        useBolsterHqStore.getState().controlPlaneUrl,
      );
      const prepared = await hqPrepareWorkspace(
        {
          changeId,
          serverUrl,
          authToken: getStoredAuthToken(),
          repo: start.repo,
          branch: start.branch,
          baseBranch: start.baseBranch,
          isPushed: start.isPushed,
        },
        (detail) => {
          if (step === "fetching") {
            show(changeId, { words, step: "fetching", detail, failure: null });
          }
        },
      );
      at("folder");
      changeWork(changeId, {
        folder: prepared.folder,
        ...(prepared.sentSha && !fetchingWork.sent
          ? { sent: prepared.sentSha }
          : {}),
      });
    } else {
      await fetchRepo(fetchingWork.repoFolder);
      changeWork(changeId, { folder: await folderFor(at("folder"), start) });
    }
    // Each time, also in a folder that was there: the agent can have written such a file.
    // Every start is looked at once more on its way (mayStart.ts). Here the person sees the
    // files on the page they are on, and before anything is called.
    await mustBeLookedAt(at("folder"));
    if (how.harness === BOLSTER_HQ) {
      await syncHqHarnessAuth();
    }
    const title = wish.change?.title ?? titleFrom(words);
    const sessionId = await conversationFor(at("agent"), title);
    changeWork(changeId, { sessionId });
    // Before the first word reaches the agent, or it would begin without ever asking. When
    // this fails, it gets nothing.
    await setPermissionMode(sessionId, how.mode);
    await applyEffort(sessionId, how.effort);
    const workForHand = at("handing");
    const attachments = await loadUnsentAttachments(
      changeId,
      workForHand.unsentFiles,
    );
    await hand(sessionId, how.harness, words, briefFor(start), attachments);
  } catch (error) {
    // Dropped or taken away meanwhile, and there is nothing to go on with.
    if (!workOn(changeId)) stopShowing(changeId);
    else
      show(changeId, {
        words,
        step,
        failure: failureOf(error, WENT_WRONG[step], how.harness),
      });
    return false;
  }
  clearUnsentAttachments(changeId);
  changeWork(changeId, {
    unsent: undefined,
    unsentFiles: undefined,
    wasAtIt: undefined,
  });
  stopShowing(changeId);
  return true;
}

const folderFor = async ({ folder, repoFolder }: LocalWork, on: CodingStart) =>
  folder && (await pathExists(folder))
    ? folder
    : makeWorkFolder(repoFolder, on);

/** The conversation there is, with everything that was said in it, or a new one. */
async function conversationFor(
  work: LocalWork,
  title: string,
): Promise<string> {
  const { sessionId, folder, harness } = work;
  await runChatRuntimeStartup();
  if (sessionId && (await reopen(work))) return sessionId;
  const serverUrl = resolveControlPlaneBaseUrl(
    useBolsterHqStore.getState().controlPlaneUrl,
  );
  const authToken = getStoredAuthToken();
  const hqMcpServers =
    serverUrl && authToken
      ? [
          {
            type: "http" as const,
            name: "bolster-hq",
            url: `${serverUrl}/api/v1/mcp`,
            headers: [{ name: "Authorization", value: `Bearer ${authToken}` }],
          },
        ]
      : undefined;
  const session = await useChatSessionStore.getState().createSession({
    workingDir: folder,
    title,
    executionTarget: await targetOf(harness),
    // Otherwise a missing sign-in would only show with the first prompt.
    deferProviderSetup: false,
    ...(hqMcpServers ? { mcpServers: hqMcpServers } : {}),
  });
  return session.id;
}

/**
 * Whether the conversation of a change may be opened on its page. It throws `RunsByItself`
 * when the person has to look at files first.
 *
 * After HQ was closed, opening it calls the agent again, and that reads the folder anew. The
 * one before it can have written files there that run commands by themselves, so they are
 * looked at as before every start. Only looking at a change used to be enough to run them.
 *
 * Not once the conversation is open: its agent runs already, and the person has to get to
 * what it says and asks. And not for a folder that is gone, where no agent starts. When Git
 * cannot say what is in the folder it stays shut, because then nobody knows.
 */
export async function mayBeOpened(work: LocalWork) {
  const { messagesBySession } = useChatStore.getState();
  if (hasConversationMessages(messagesBySession[work.sessionId])) return;
  if (await pathExists(work.folder)) await mustBeLookedAt(work);
}

/** Brings a conversation back, with its agent in the folder of its change. Files that run
    by themselves have to be looked at before.
    @returns false when it is gone from this computer, which a new one makes up for */
export async function reopen({
  sessionId,
  folder,
}: LocalWork): Promise<boolean> {
  try {
    if (!useChatSessionStore.getState().getSession(sessionId))
      await openStoredSession(sessionId);
  } catch (error) {
    if (isAcpSessionNotFoundError(error)) return false;
    throw error;
  }
  moveTo(folder, sessionId);
  // When this fails, the conversation itself says so and why.
  await loadSessionMessagesAndPrepare(sessionId);
  return true;
}

/** A conversation that is opened while its folder is gone goes on in a general one, and the
    chat keeps that. Once the folder was made again, the agent would have worked in the wrong
    place. */
function moveTo(folder: string, sessionId: string) {
  const { getSession, patchSession, clearActiveWorkspace } =
    useChatSessionStore.getState();
  if (getSession(sessionId)?.workingDir === folder) return;
  clearActiveWorkspace(sessionId);
  patchSession(sessionId, { workingDir: folder });
  clearSessionLoadWarningNotice(sessionId);
}

/** The server cannot know that this computer still had the branch from an earlier time, and
    that it may be older here than on GitHub. Sending never overwrites what is there. */
const briefFor = ({ brief, branch, isPushed }: CodingStart) =>
  isPushed
    ? `${brief}\n\n# Before you begin\nWhen origin/${branch} has commits that are not here, merge it into this branch first and keep what both did.`
    : brief;

/** Forwards the chosen thinking effort when the session's model offers a matching level.
    Models without an effort option ignore it quietly so session creation never fails for it. */
async function applyEffort(
  sessionId: string,
  wanted: EffortChoice | undefined,
) {
  if (!wanted) return;
  const session = useChatSessionStore.getState().getSession(sessionId);
  const current = session?.reasoningEffort;
  if (!current) return;
  const optionId = resolveEffortOptionId(wanted, current.options);
  if (!optionId || optionId === current.currentValue) return;
  try {
    const snapshots = await acpSetSessionConfigOption(
      sessionId,
      current.configId,
      optionId,
      { reasoningEffortValue: optionId },
    );
    useChatSessionStore.getState().patchSession(sessionId, {
      reasoningEffort: snapshots.reasoningEffort ?? {
        ...current,
        currentValue: optionId,
      },
    });
  } catch {
    // Non-fatal: the conversation still begins with the model's default effort.
  }
}

/** Done once the agent has it, which is when it shows in the conversation. What comes after
    that shows there too. The person sees their own words. What HQ tells the agent beside
    them, such as the plan and how it works here, goes along without filling the page. */
const hand = (
  sessionId: string,
  harness: string,
  words: string,
  brief: string,
  attachments?: ChatAttachmentDraft[],
) =>
  new Promise<void>((resolve, reject) => {
    sendPromptInBackground(
      sessionId,
      words,
      harness,
      undefined,
      { assistantPrompt: brief },
      attachments,
      undefined,
      () => resolve(),
    ).then(resolve, reject);
  });
