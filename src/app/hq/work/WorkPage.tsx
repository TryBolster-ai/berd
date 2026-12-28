import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { plural, useAction } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import type {
  Change,
  ProductDetail,
} from "@/features/bolster-hq/products/types";
import { useBackFromGitHub } from "@/features/bolster-hq/products/useBackFromGitHub";
import {
  openProduct,
  productApi,
} from "@/features/bolster-hq/products/useProducts";
import { DropForm } from "@/features/bolster-hq/products/work/changeParts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { sendPromptInBackground } from "@/features/chat/lib/backgroundSend";
import { hasConversationMessages } from "@/features/chat/lib/sessionReplayReplacement";
import { stopSession } from "@/features/chat/lib/stopSession";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { getChosenPermissionMode } from "@/features/chat/stores/permissionModeStore";
import { runCommandInTerminalSession } from "@/features/terminal/lib/terminalSessionManager";
import { pathExists } from "@/shared/api/system";
import type { ChatAttachmentDraft } from "@/shared/types/messages";
import { LinkHostProvider } from "@/shared/ui/LinkHost";
import { agentStateOf, useAgentState } from "../agents/agentState";
import { type HowItWorks, modeFor } from "../agents/howItWorks";
import { leakIn, oftenSecret } from "../leak";
import {
  changeWork,
  type LaunchMode,
  type LocalWork,
  useLocalWork,
  workOn,
} from "../localWork";
import { ask, useQuestions } from "../mayStart";
import {
  clearPullNotice,
  conflictPrompt,
  pullLatestFromBase,
  pullSummaryText,
  usePulling,
} from "../pullLatest";
import { sendWork, useParcels } from "../sendWork";
import { HeaderButtons } from "../side/HeaderButtons";
import { useLinksToPanel } from "../side/linksToPanel";
import { usePreview } from "../side/preview/usePreview";
import { SidePanel } from "../side/SidePanel";
import { closeSide, offerTab, showTab, sideOf, useSide } from "../side/side";
import { sideTerminalKey } from "../side/TerminalTab";
import { usePanelKeys } from "../side/usePanelKeys";
import { usePanelSize } from "../side/usePanelSize";
import { startWork, usePreparing, whenPrepared } from "../startWork";
import { useIsLookedAt, useLook } from "../useLook";
import { linesOf } from "../workFolder";
import { CleanUpDialog } from "./CleanUpDialog";
import { Conversation } from "./Conversation";
import { GettingReadyLine, GettingReadyPage } from "./GettingReady";
import { MergeDialog } from "./MergeDialog";
import { NextStep, Strip } from "./NextStep";
import { cleanSummary, isCodeFixableError, SendDialog } from "./SendDialog";
import { lastSummary } from "./lastSummary";
import { type Difference, useDifference } from "./useDifference";
import { isOver, whereItStands } from "./whereItStands";
import { statusWords } from "./words";
import { Asks, WorkHeader } from "./WorkHeader";

/** A change that is coded on this computer: the conversation with the agent, beside it what
    the agent makes and what the person looks at meanwhile, and around both everything until
    people have it. */
export function WorkPage({
  detail,
  change,
  work,
}: {
  detail: ProductDetail;
  change: Change;
  work: LocalWork;
}) {
  const { product } = detail;
  const me = useBolsterHqStore((s) => s.currentUserId);
  const agent = useAgentState(work.sessionId);
  const preparing = usePreparing((s) => s[change.id]);
  const parcel = useParcels((s) => s[change.id]);
  const pull = usePulling((s) => s[change.id]);
  const question = useQuestions((s) => s[change.id]);
  const sending = Boolean(parcel?.step);
  const pulling = Boolean(pull?.busy);
  const talked = useChatStore((s) =>
    hasConversationMessages(s.messagesBySession[work.sessionId]),
  );
  const unread = useChatStore((s) =>
    Boolean(s.sessionStateById[work.sessionId]?.hasUnread),
  );
  // One that is not on this computer any more has no message box. What was marked up for it
  // used to vanish.
  const hasConversation = useChatSessionStore((s) =>
    s.sessions.some(({ id }) => id === work.sessionId),
  );
  const [dialog, setDialog] = useState<
    "send" | "merge" | "drop" | "away" | null
  >(null);
  const [problem, setProblem] = useState("");
  const { busy: asking, error, run } = useAction();

  const repo = product.repos.find((r) => r.repo === work.repo);
  const baseBranch = repo?.baseBranch ?? "main";
  const isHq = Boolean(repo?.isHq);
  const difference = useDifference(work, baseBranch, agent);
  useBackFromGitHub(change);

  const standing = whereItStands(change, work, me);
  const over = isOver(standing);
  const { files, unsent } = difference;
  const gettingReady = preparing !== undefined && !preparing.failure;
  const isStopped = Boolean(preparing?.failure?.runs);
  const look = useLook(change.id, work, baseBranch, gettingReady || isStopped);
  const isLookedAt = useIsLookedAt(change.id);
  const asksHere = isStopped || Boolean(look.failure?.runs);
  const folderGone = useFolderGone(work.folder, gettingReady);
  const hasFolder = Boolean(work.folder) && !folderGone;
  const unsentLines = unsent && !folderGone ? sum(unsent) : 0;
  // A folder that is gone cannot be compared either, and there that is said better.
  const cannotLook = !files && !folderGone && difference.error;
  const waits = preparing !== undefined || work.unsent !== undefined;
  const busy = asking || gettingReady || pulling || agent !== "idle";
  const isSent = Boolean(work.sent) && standing !== "here";
  const sendLabel = isSent ? "Deploy again" : "Deploy";
  const savedLaunchMode = useLocalWork((s) => s.launchMode);
  const activeLaunchMode: LaunchMode = product.mayDecide
    ? (savedLaunchMode ?? "now")
    : false;
  const isAllDeployed =
    !sending &&
    (over || (isSent && unsentLines === 0)) &&
    standing !== "elsewhere";
  const mayPull = !over && standing !== "elsewhere" && !waits && hasFolder;
  const maySend =
    !over &&
    standing !== "elsewhere" &&
    !waits &&
    !folderGone &&
    (!isSent || unsentLines > 0);
  const showDeployButton =
    standing !== "elsewhere" &&
    !waits &&
    !folderGone &&
    (maySend || sending || isAllDeployed);

  const row = useRef<HTMLDivElement>(null);
  const room = usePanelSize(row);
  const { isOpen: isPanelOpen } = useSide(change.id);
  const preview = usePreview({
    changeId: change.id,
    work,
    mayRun: hasFolder,
    mayStartByItself: !over && !waits && isLookedAt,
  });
  const links = useLinksToPanel(change.id);
  usePanelKeys(change.id);

  // Like Claude's sidebar Design mode: when the coding agent publishes a new mock-up onto
  // the Design Canvas during an active coding session, reveal the Design tab automatically
  // (unless the person explicitly closed the panel or picked another tab).
  const seenMockupsRef = useRef({
    changeId: change.id,
    count: detail.mockups.length,
  });
  useEffect(() => {
    if (seenMockupsRef.current.changeId !== change.id) {
      seenMockupsRef.current = {
        changeId: change.id,
        count: detail.mockups.length,
      };
      return;
    }
    if (detail.mockups.length > seenMockupsRef.current.count && !over) {
      offerTab(change.id, "design");
    }
    seenMockupsRef.current.count = detail.mockups.length;
  }, [change.id, detail.mockups.length, over]);

  const hand = (words: string, how = howNow(work), agreed = false) =>
    void run(() =>
      startWork({
        productId: product.id,
        change,
        repo: { id: repo?.id ?? "", repo: work.repo },
        repoFolder: work.repoFolder,
        how,
        words,
        agreed,
      }),
    );
  const goOn = () => hand(work.unsent ?? `Go on with “${change.title}”`);
  const pullLatest = async () => {
    const outcome = await pullLatestFromBase(change, baseBranch);
    if (outcome?.updated) {
      void difference.refetch();
    }
  };
  const handAgain = (how: HowItWorks, agreed: boolean) =>
    hand(work.unsent ?? "", how, agreed);
  const canStartFollowUp = standing === "merged" || standing === "live";
  // Reopens a merged/released change right inside the same session on a fresh branch so
  // the person keeps their conversation, folder, and agent context instead of starting over.
  const continueChange = async (): Promise<boolean> => {
    let reopened = false;
    await run(async () => {
      const started = await productApi.codeChange(change, {
        harness: work.harness,
        repoId: repo?.id,
        reopen: true,
      });
      changeWork(change.id, {
        branch: started.branch,
        claim: started.claim,
        sent: undefined,
      });
      reopened = true;
    });
    if (!reopened) return false;
    if (hasFolder) {
      const outcome = await pullLatestFromBase(change, baseBranch);
      if (outcome?.updated) {
        void difference.refetch();
      }
    }
    return true;
  };
  const startFollowUp = async (
    words: string,
    attachments?: ChatAttachmentDraft[],
  ): Promise<boolean> => {
    const trimmed = words.trim();
    if (!trimmed && !attachments?.length) return false;
    if (hasConversation) {
      const ok = await continueChange();
      if (!ok) return false;
      await sendPromptInBackground(
        work.sessionId,
        trimmed || "Follow-up change",
        work.harness,
        undefined,
        {},
        attachments?.length ? attachments : undefined,
      );
      return true;
    }
    let createdId: string | null = null;
    await run(async () => {
      const started = await startWork({
        productId: product.id,
        change: null,
        repo: { id: repo?.id ?? "", repo: work.repo },
        repoFolder: work.repoFolder || "hq-managed",
        how: howNow(work),
        words: trimmed || "Follow-up change",
        attachments: attachments?.length ? attachments : undefined,
      });
      createdId = started.changeId;
    });
    if (!createdId) return false;
    openProduct(product.id, { tab: "code", codingId: createdId });
    return true;
  };
  const close = () => setDialog(null);
  // 1-click deploy straight from the header using the remembered launch mode (defaulting to
  // Launch now when the person can merge). Falls back to SendDialog whenever secrets, leaks,
  // multi-branch targets, prior errors, or a missing summary need human eyes first.
  const handleQuickDeploy = async () => {
    if (sending || parcel?.failure || !files?.length) {
      setDialog("send");
      return;
    }
    if (
      product.settings.deploy?.autoManage ||
      leakIn(files) ||
      oftenSecret(files).length > 0
    ) {
      setDialog("send");
      return;
    }
    const title = (work.words?.title ?? change.title).trim();
    const what = (
      work.words?.what ??
      cleanSummary(
        lastSummary(
          useChatStore.getState().messagesBySession[work.sessionId] ?? [],
        ),
      )
    ).trim();
    const tryIt = (work.words?.tryIt ?? "").trim();
    if (!title || !what) {
      setDialog("send");
      return;
    }
    const ok = await sendWork(
      change,
      { title, what, tryIt },
      baseBranch,
      [],
      activeLaunchMode,
    );
    if (ok) {
      toast.success(
        activeLaunchMode === "now"
          ? "Deployed and merged"
          : activeLaunchMode === "whenReady"
            ? "Auto-launch queued"
            : "Pull request opened",
      );
      return;
    }
    const latest = useParcels.getState()[change.id];
    if (
      latest?.failure &&
      !latest.isLost &&
      isCodeFixableError(latest.failure)
    ) {
      hand(
        `Deploy hit a problem and needs an automatic fix:\n\n${latest.failure}\n\nResolve this cleanly right now (bring any conflicting files up to date with latest ${baseBranch}, run checks, and finish without asking me).`,
      );
      return;
    }
    setDialog("send");
  };
  const toggleTerminal = () => {
    const { isOpen, front } = sideOf(change.id);
    if (isOpen && front === "terminal") closeSide(change.id, "person");
    else showTab(change.id, "terminal");
  };
  const runInSideTerminal = (command: string) => {
    if (!hasFolder) return;
    showTab(change.id, "terminal");
    runCommandInTerminalSession(
      sideTerminalKey(change.id, work.sessionId),
      command,
    );
  };

  return (
    <div className="h-full flex flex-col relative">
      <LinkHostProvider host={links}>
        <div ref={row} className="relative flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 h-full flex flex-col">
            <WorkHeader
              product={product}
              change={change}
              baseBranch={baseBranch}
              pulling={pulling}
              status={statusWords({
                work,
                preparing,
                parcel,
                agent,
                standing,
                unread,
              })}
              onPullLatest={
                mayPull && !busy && !sending
                  ? () => void pullLatest()
                  : undefined
              }
              onDrop={
                product.mayDecide && !over ? () => setDialog("drop") : undefined
              }
              onCleanUp={() => setDialog("away")}
            >
              <HeaderButtons changeId={change.id} files={files} />
              {mayPull && agent === "idle" && (
                <Button
                  disabled={busy || sending || pulling}
                  title={`Pull latest from ${baseBranch}`}
                  onClick={() => void pullLatest()}
                >
                  <FaIcon name="refresh" className="w-3 h-3" spin={pulling} />
                  <span className="@max-3xl/work:sr-only">
                    {pulling ? "Pulling…" : `Pull ${baseBranch}`}
                  </span>
                </Button>
              )}
              {showDeployButton &&
                (isAllDeployed ? (
                  <Button
                    icon="check"
                    disabled
                    title="Everything on this branch is merged and deployed"
                  >
                    <span className="@max-3xl/work:sr-only">Deployed</span>
                  </Button>
                ) : (
                  <div className="inline-flex items-center">
                    <Button
                      kind="main"
                      icon={sending ? "refresh" : "parachute"}
                      className="rounded-r-none"
                      // While it sends, clicking shows how far it is.
                      disabled={
                        (!sending && agent !== "idle") ||
                        !files?.length ||
                        !(isLookedAt || sending) ||
                        pulling
                      }
                      title={
                        sending
                          ? parcel?.step === "waiting"
                            ? "Deploying — this may take a bit longer than usual"
                            : "Deploying"
                          : isLookedAt
                            ? (whyNotSend(files, cannotLook) ??
                              quickDeployTitle(sendLabel, activeLaunchMode))
                            : LOOK_FIRST
                      }
                      onClick={() => void handleQuickDeploy()}
                    >
                      <span className="@max-3xl/work:sr-only">
                        {sending ? "Deploying…" : sendLabel}
                      </span>
                    </Button>
                    <button
                      type="button"
                      aria-label="Deploy options"
                      title="Edit title, summary, or launch mode"
                      disabled={
                        (!sending && agent !== "idle") ||
                        !files?.length ||
                        !(isLookedAt || sending) ||
                        pulling
                      }
                      onClick={() => setDialog("send")}
                      className="b-btn b-btn-bolster rounded-l-none px-1.5 border-l border-black/15"
                    >
                      <FaIcon name="chevronDown" className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
            </WorkHeader>

            {(error || problem || cannotLook) && (
              <Strip icon="warning">
                <ErrorText>{error || problem || cannotLook}</ErrorText>
              </Strip>
            )}
            {pull?.busy && !over && (
              <Strip icon="refresh">
                {pull.detail || `Pulling latest from ${baseBranch}…`}
              </Strip>
            )}
            {!pull?.busy && pull?.failure && !over && (
              <Strip
                icon="warning"
                actions={
                  <Button onClick={() => clearPullNotice(change.id)}>
                    Dismiss
                  </Button>
                }
              >
                <ErrorText>{pull.failure}</ErrorText>
              </Strip>
            )}
            {!pull?.busy && pull?.result && !over && (
              <Strip
                icon={pull.result.conflicts.length > 0 ? "warning" : "check"}
                actions={
                  <>
                    {pull.result.conflicts.length > 0 && (
                      <Button
                        disabled={busy}
                        onClick={() => {
                          const conflicts = pull.result?.conflicts ?? [];
                          const branch = pull.result?.baseBranch ?? baseBranch;
                          clearPullNotice(change.id);
                          hand(conflictPrompt(branch, conflicts));
                        }}
                      >
                        Hand conflicts to the agent
                      </Button>
                    )}
                    <Button onClick={() => clearPullNotice(change.id)}>
                      Dismiss
                    </Button>
                  </>
                }
              >
                {pull.result.conflicts.length > 0 ? (
                  <>
                    Pulled latest from {pull.result.baseBranch}, but{" "}
                    {plural(pull.result.conflicts.length, "file")} had
                    conflicts: {pull.result.conflicts.slice(0, 5).join(", ")}
                    {pull.result.conflicts.length > 5
                      ? ` and ${pull.result.conflicts.length - 5} more`
                      : ""}
                    .
                  </>
                ) : (
                  pullSummaryText(pull.result)
                )}
              </Strip>
            )}
            {/* After "Not now". Where the page shows files itself, it asks there. */}
            {question &&
              !question.isOpen &&
              !gettingReady &&
              !asksHere &&
              !over && (
                <Strip
                  icon="warning"
                  actions={
                    <Button onClick={() => void ask(change.id, question.files)}>
                      Look at them
                    </Button>
                  }
                >
                  No agent was started, because files in the folder run commands
                  by themselves.
                </Strip>
              )}
            {/* Where somebody else has it, the strip below says so and offers the way back. */}
            {parcel?.failure &&
              !parcel.isLost &&
              !over &&
              dialog !== "send" && (
                <Strip
                  icon="warning"
                  actions={
                    <Button onClick={() => setDialog("send")}>See why</Button>
                  }
                >
                  It was not sent.
                </Strip>
              )}
            {work.wasAtIt &&
              agent === "idle" &&
              !waits &&
              !over &&
              standing === "here" && (
                <Strip
                  icon="pause"
                  actions={
                    <Button kind="main" disabled={busy} onClick={goOn}>
                      Go on
                    </Button>
                  }
                >
                  It was cut off when Bolster HQ closed.
                </Strip>
              )}
            <NextStep
              {...{ product, change, me, standing, isHq, busy }}
              {...{ folderGone, unsentLines }}
              onGoOn={goOn}
              onContinue={
                canStartFollowUp ? () => void continueChange() : undefined
              }
              onFix={() => hand(whatToFix(change))}
              onMerge={() => setDialog("merge")}
              onCleanUp={() => setDialog("away")}
            />
            {waits && talked && !over && (
              <div
                className="shrink-0 max-h-1/2 overflow-y-auto b-scroll px-4 py-2.5"
                style={{ borderBottom: "1px solid var(--b-line-card)" }}
              >
                <GettingReadyLine
                  {...{ work, preparing }}
                  onTryAgain={handAgain}
                />
              </div>
            )}

            {/* The chat keeps a margin around itself, which should not show here. Its layers
                stay among themselves, or its buttons would show through a panel over it. */}
            <main
              className="isolate flex-1 min-w-0 min-h-0"
              // Under the panel nobody sees where they write.
              inert={isPanelOpen && room.isOver}
              style={{ background: "var(--b-white)" }}
            >
              {waits && !talked ? (
                <GettingReadyPage
                  {...{ work, preparing }}
                  onTryAgain={over ? undefined : handAgain}
                />
              ) : (
                <Conversation
                  changeId={change.id}
                  work={work}
                  look={look}
                  isOver={over}
                  isHeld={gettingReady || !isLookedAt}
                  occupied={isPanelOpen && !room.isOver ? room.width : 0}
                  toolbarAccessory={<Asks work={work} onError={setProblem} />}
                  onToggleTerminal={hasFolder ? toggleTerminal : undefined}
                  onRunShellCommand={hasFolder ? runInSideTerminal : undefined}
                  onFollowUpSend={canStartFollowUp ? startFollowUp : undefined}
                  onGone={goOn}
                />
              )}
            </main>
          </div>
          <SidePanel
            {...{ detail, change, work, preview, difference, room, hasFolder }}
            takesWords={
              (!over || canStartFollowUp) &&
              !gettingReady &&
              isLookedAt &&
              hasConversation
            }
          />
        </div>
      </LinkHostProvider>

      {dialog === "send" && files && (
        <SendDialog
          {...{ product, change, work, baseBranch, files, isHq }}
          mayMerge={product.mayDecide}
          onClose={close}
          onAskAgent={hand}
        />
      )}
      {dialog === "merge" && (
        <MergeDialog change={change} isHq={isHq} onClose={close} />
      )}
      {dialog === "drop" && !over && (
        <HqDialog title="Drop it?" onClose={close}>
          <div className="space-y-3">
            <p className="text-sm">
              Nobody goes on with it then. Its folder stays on this computer
              until you take it off.
            </p>
            <DropForm
              change={change}
              label="Drop it"
              onCancel={close}
              onDone={() => void endIt(change.id)}
            />
          </div>
        </HqDialog>
      )}
      {dialog === "away" && (
        <CleanUpDialog
          changeId={change.id}
          {...{ work, standing, baseBranch }}
          onClose={close}
        />
      )}
    </div>
  );
}

const sum = (files: Parameters<typeof linesOf>[0]) => {
  const { added, removed } = linesOf(files);
  return added + removed;
};

const whatToFix = ({ checks }: Change) =>
  [
    "Put right what the checks found:",
    ...checks
      .filter(({ state }) => state === "problem")
      .map(({ text, detail }) => `- ${text}${detail && `: ${detail}`}`),
  ].join("\n");

/** Said where Send would run the project's hooks from the folder (`useIsLookedAt`). Preview
    can always be pressed: it shows the files in its own place. */
const LOOK_FIRST = "Its files have to be looked at first";

/** Said where the button cannot be pressed. It used to say that nothing is different also
    while the files were being looked at and when that had failed. */
function whyNotSend(files: Difference["files"], cannotLook: string | false) {
  if (files) return files.length ? undefined : "Nothing is different yet";
  return cannotLook || "Looking at the files";
}

function quickDeployTitle(sendLabel: string, mode: LaunchMode) {
  if (mode === "now") return `${sendLabel} — merge & ship immediately`;
  if (mode === "whenReady") return `${sendLabel} — merge once checks pass`;
  return `${sendLabel} — open pull request for review`;
}

/** Nobody goes on with a dropped change, and neither does the agent here. The server says so
    too, but only when it next hears of it, and that long the agent worked for nothing. One
    that is still being called is stopped as soon as it is there.

    The claim goes first. It was the person's own doing, so nothing has to tell them later
    that they lost the change. */
async function endIt(changeId: string) {
  changeWork(changeId, { claim: "" });
  await whenPrepared(changeId);
  const { sessionId = "" } = workOn(changeId) ?? {};
  if ((agentStateOf(sessionId) ?? "idle") !== "idle")
    await stopSession(sessionId);
}

/** As it was going: the same agent, asking as much as before. Where that is not known, it
    asks as much as the person last wanted, and never less by accident. */
const howNow = ({ harness, sessionId }: LocalWork): HowItWorks => ({
  harness,
  mode: modeFor(
    harness,
    getChosenPermissionMode(sessionId) ?? useLocalWork.getState().last?.mode,
  ),
});

/** Somebody may have thrown it away with another program. It is looked for again when a new
    one is being made. */
function useFolderGone(folder: string, gettingReady: boolean) {
  const { data = true } = useQuery({
    queryKey: ["hq-code-folder", folder, gettingReady],
    enabled: Boolean(folder),
    queryFn: () => pathExists(folder),
    refetchOnWindowFocus: true,
  });
  return !data;
}
