import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { useAction } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import type { Change, Product } from "@/features/bolster-hq/products/types";
import { useBackFromGitHub } from "@/features/bolster-hq/products/useBackFromGitHub";
import { DropForm } from "@/features/bolster-hq/products/work/changeParts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { hasConversationMessages } from "@/features/chat/lib/sessionReplayReplacement";
import { stopSession } from "@/features/chat/lib/stopSession";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { getChosenPermissionMode } from "@/features/chat/stores/permissionModeStore";
import { pathExists } from "@/shared/api/system";
import { agentStateOf, useAgentState } from "../agents/agentState";
import { type HowItWorks, modeFor } from "../agents/howItWorks";
import { changeWork, type LocalWork, useLocalWork, workOn } from "../localWork";
import { ask, useQuestions } from "../mayStart";
import { useParcels } from "../sendWork";
import { startWork, usePreparing, whenPrepared } from "../startWork";
import { useIsLookedAt, useLook } from "../useLook";
import { linesOf } from "../workFolder";
import { ChangesPanel } from "./ChangesPanel";
import { CleanUpDialog } from "./CleanUpDialog";
import { Conversation } from "./Conversation";
import { GettingReadyLine, GettingReadyPage } from "./GettingReady";
import { Lines } from "./Lines";
import { MergeDialog } from "./MergeDialog";
import { NextStep, Strip } from "./NextStep";
import { SendDialog } from "./SendDialog";
import { SIDE_PANEL_WIDTH } from "./SidePanel";
import { TryPanel } from "./TryPanel";
import { type Difference, useDifference } from "./useDifference";
import { useTryout } from "./useTryout";
import { isOver, whereItStands } from "./whereItStands";
import { statusWords } from "./words";
import { StopButton, WorkHeader } from "./WorkHeader";

/** A change that is coded on this computer: the conversation with the agent, and around it
    everything until people have it. */
export function WorkPage({
  product,
  change,
  work,
}: {
  product: Product;
  change: Change;
  work: LocalWork;
}) {
  const me = useBolsterHqStore((s) => s.currentUserId);
  const agent = useAgentState(work.sessionId);
  const preparing = usePreparing((s) => s[change.id]);
  const parcel = useParcels((s) => s[change.id]);
  const question = useQuestions((s) => s[change.id]);
  const sending = Boolean(parcel?.step);
  const talked = useChatStore((s) =>
    hasConversationMessages(s.messagesBySession[work.sessionId]),
  );
  const [panel, setPanel] = useState<"changes" | "try" | null>(null);
  const [dialog, setDialog] = useState<
    "send" | "merge" | "drop" | "away" | null
  >(null);
  const [problem, setProblem] = useState("");
  const { busy: asking, error, run } = useAction();

  const repo = product.repos.find((r) => r.repo === work.repo);
  const baseBranch = repo?.baseBranch ?? "main";
  const isHq = Boolean(repo?.isHq);
  const difference = useDifference(work, baseBranch, agent);
  const trying = useTryout(work.folder);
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
  const unsentLines = unsent && !folderGone ? sum(unsent) : 0;
  // A folder that is gone cannot be compared either, and there that is said better.
  const cannotLook = !files && !folderGone && difference.error;
  const waits = preparing !== undefined || work.unsent !== undefined;
  const busy = asking || gettingReady || agent !== "idle";
  const isSent = Boolean(work.sent) && standing !== "here";
  const maySend =
    !over &&
    standing !== "elsewhere" &&
    !waits &&
    !folderGone &&
    (!isSent || unsentLines > 0);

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
  const handAgain = (how: HowItWorks, agreed: boolean) =>
    hand(work.unsent ?? "", how, agreed);
  const close = () => setDialog(null);

  return (
    <div className="h-full flex flex-col relative">
      <WorkHeader
        change={change}
        work={work}
        status={statusWords({ work, preparing, parcel, agent, standing })}
        onDrop={
          product.mayDecide && !over ? () => setDialog("drop") : undefined
        }
        onCleanUp={() => setDialog("away")}
        onError={setProblem}
      >
        {work.folder && !folderGone && (
          <Button
            aria-pressed={panel === "changes"}
            onClick={() => setPanel(panel === "changes" ? null : "changes")}
          >
            Changes
            {files && files.length > 0 && <Lines files={files} />}
          </Button>
        )}
        {trying.possible && !folderGone && !waits && (
          <Button
            aria-pressed={panel === "try"}
            disabled={!isLookedAt}
            title={isLookedAt ? undefined : LOOK_FIRST}
            onClick={() => {
              setPanel("try");
              void trying.start();
            }}
          >
            Try it
          </Button>
        )}
        {agent !== "idle" ? (
          <StopButton onStop={() => stopSession(work.sessionId)} />
        ) : (
          (maySend || sending) && (
            <Button
              kind="main"
              icon="send"
              // While it sends, this only shows how far that is.
              disabled={!files?.length || !(isLookedAt || sending)}
              title={
                isLookedAt || sending
                  ? whyNotSend(files, cannotLook)
                  : LOOK_FIRST
              }
              onClick={() => setDialog("send")}
            >
              {isSent ? "Send again" : "Send"}
            </Button>
          )
        )}
      </WorkHeader>

      {(error || problem || cannotLook) && (
        <Strip icon="warning">
          <ErrorText>{error || problem || cannotLook}</ErrorText>
        </Strip>
      )}
      {/* After "Not now". Where the page shows files itself, it asks there. */}
      {question && !question.isOpen && !gettingReady && !asksHere && !over && (
        <Strip
          icon="warning"
          actions={
            <Button onClick={() => void ask(change.id, question.files)}>
              Look at them
            </Button>
          }
        >
          No agent was started, because files in the folder run commands by
          themselves.
        </Strip>
      )}
      {/* Where somebody else has it, the strip below says so and offers the way back. */}
      {parcel?.failure && !parcel.isLost && !over && dialog !== "send" && (
        <Strip
          icon="warning"
          actions={<Button onClick={() => setDialog("send")}>See why</Button>}
        >
          It was not sent.
        </Strip>
      )}
      <NextStep
        {...{ product, change, me, standing, isHq, busy }}
        {...{ folderGone, unsentLines }}
        onGoOn={goOn}
        onFix={() => hand(whatToFix(change))}
        onMerge={() => setDialog("merge")}
        onCleanUp={() => setDialog("away")}
      />
      {waits && talked && !over && (
        <div
          className="shrink-0 max-h-1/2 overflow-y-auto b-scroll px-4 py-2.5"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <GettingReadyLine {...{ work, preparing }} onTryAgain={handAgain} />
        </div>
      )}

      <div className="flex-1 min-h-0 flex">
        {/* The chat keeps a margin around itself, which should not show here. */}
        <main
          className="flex-1 min-w-0 h-full"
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
              occupied={panel ? SIDE_PANEL_WIDTH : 0}
              onGone={goOn}
            />
          )}
        </main>
        {panel === "changes" && (
          <ChangesPanel
            difference={difference}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === "try" && (
          <TryPanel
            trying={trying}
            isLookedAt={isLookedAt}
            onClose={() => setPanel(null)}
          />
        )}
      </div>

      {dialog === "send" && files && (
        <SendDialog
          {...{ change, work, baseBranch, files }}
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

/** Said where a button would run something from the folder (`useIsLookedAt`). */
const LOOK_FIRST = "Its files have to be looked at first";

/** Said where the button cannot be pressed. It used to say that nothing is different also
    while the files were being looked at and when that had failed. */
function whyNotSend(files: Difference["files"], cannotLook: string | false) {
  if (files) return files.length ? undefined : "Nothing is different yet";
  return cannotLook || "Looking at the files";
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
