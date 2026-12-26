import { LONGEST } from "@hq-shared/products/changes.mjs";
import { useState } from "react";
import { openApp } from "@/features/bolster-hq/apps/useApps";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { Muted } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import type { Change } from "@/features/bolster-hq/products/types";
import {
  ErrorText,
  INPUT_CLASS,
  Labelled,
} from "@/features/bolster-hq/workflows/fields";
import { useChatStore } from "@/features/chat/stores/chatStore";
import type { FileChange } from "@/shared/api/git";
import { leakIn, oftenSecret } from "../leak";
import { changeWork, type LocalWork, type Words } from "../localWork";
import {
  type MergeChoice,
  type SendStep,
  sendWork,
  useParcels,
} from "../sendWork";
import { useIsLookedAt } from "../useLook";
import { isManagedWork } from "../workFolder";
import { Lines } from "./Lines";
import { lastSummary } from "./lastSummary";

const DOING: Record<SendStep, string> = {
  checking: "Looking through the files",
  sending: "Sending it to GitHub. The project may check it first",
  opening: "Asking for the pull request",
};

/** The words that go with a change, and the last look before it leaves this computer. What
    is typed is kept with the change until it was sent, also when HQ is closed or starts
    again for an update.

    It can be closed while it sends: the header says that it is on its way, and here is how
    far it is and why it failed when it did. */
export function SendDialog({
  change,
  work,
  baseBranch,
  files,
  isHq = false,
  mayMerge = true,
  onClose,
  onAskAgent,
}: {
  change: Change;
  work: LocalWork;
  baseBranch: string;
  files: FileChange[];
  isHq?: boolean;
  mayMerge?: boolean;
  onClose: () => void;
  /** Hands what went wrong to the agent, which can often put it right. */
  onAskAgent: (words: string) => void;
}) {
  const parcel = useParcels((s) => s[change.id]);
  // Sending runs the project's own Git hooks.
  const isLookedAt = useIsLookedAt(change.id);
  const [suggested] = useState<Words>(() => ({
    title: change.title,
    what: lastSummary(
      useChatStore.getState().messagesBySession[work.sessionId] ?? [],
    ),
    tryIt: "",
  }));
  const [looked, setLooked] = useState(false);
  const { step, failure, isLost } = parcel ?? {};
  const words = work.words ?? suggested;
  const edit = (patch: Partial<Words>) =>
    changeWork(change.id, { words: { ...words, ...patch } });
  const secret = oftenSecret(files);
  const leak = leakIn(files);
  const ready =
    words.title.trim() &&
    words.what.trim() &&
    !leak &&
    (looked || !secret.length);

  const send = async (mergeChoice: MergeChoice = false) => {
    const trimmed = {
      title: words.title.trim(),
      what: words.what.trim(),
      tryIt: words.tryIt.trim(),
    };
    if (
      await sendWork(
        change,
        trimmed,
        baseBranch,
        looked ? secret : [],
        mergeChoice,
      )
    )
      onClose();
  };
  const isGithubAccessError = Boolean(
    failure &&
      /(403|401|personal access token|resource not accessible|permission)/i.test(
        failure,
      ),
  );

  return (
    <HqDialog
      title="Deploy"
      onClose={onClose}
      wide
      footer={
        <>
          {step && (
            <div className="mr-auto">
              <BusyLine>{DOING[step]}</BusyLine>
            </div>
          )}
          <Button kind="quiet" onClick={onClose}>
            {step ? "Close" : "Cancel"}
          </Button>
          {mayMerge && (
            <>
              <Button
                disabled={Boolean(step) || !ready || !isLookedAt}
                onClick={() => void send("now")}
              >
                Push & merge now
              </Button>
              <Button
                disabled={Boolean(step) || !ready || !isLookedAt}
                onClick={() => void send("whenReady")}
              >
                Send, and merge once the checks pass
              </Button>
            </>
          )}
          <Button
            kind="main"
            icon="parachute"
            disabled={Boolean(step) || !ready || !isLookedAt}
            onClick={() => void send(false)}
          >
            {failure ? "Deploy again" : "Deploy"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm">
          <Lines files={files} /> lines go to {work.repo} on GitHub as a pull
          request,{" "}
          {isManagedWork(work)
            ? "through Bolster HQ"
            : "with your own sign-in there"}
          . The tests run, and then a person merges it. Whoever can read{" "}
          {work.repo} can read this too.
        </p>
        <Labelled label="Title">
          <input
            value={words.title}
            onChange={(e) => edit({ title: e.target.value })}
            maxLength={LONGEST.title}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled
          label="What people get from it"
          help="No names of customers or of people who work here"
        >
          <textarea
            rows={6}
            value={words.what}
            onChange={(e) => edit({ what: e.target.value })}
            maxLength={LONGEST.what}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled label="How somebody can try it" optional>
          <textarea
            rows={2}
            value={words.tryIt}
            onChange={(e) => edit({ tryIt: e.target.value })}
            maxLength={LONGEST.tryIt}
            className={INPUT_CLASS}
          />
        </Labelled>
        {leak && (
          <ErrorText>
            There is a key or password in {leak}. It has to come out before this
            can be sent.
          </ErrorText>
        )}
        {!leak && secret.length > 0 && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={looked}
              onChange={(e) => setLooked(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Files with such a name often hold passwords: {secret.join(", ")}.
              I looked, and there are none in{" "}
              {secret.length > 1 ? "them" : "it"}
            </span>
          </label>
        )}
        {failure && (
          <div className="space-y-2">
            <ErrorText>
              <span className="whitespace-pre-wrap break-words">{failure}</span>
            </ErrorText>
            {/* An agent can not put right that somebody else has it, and handing it over
                would take it away from them. */}
            {!isLost && (
              <div className="flex flex-wrap gap-2">
                {isGithubAccessError && (
                  <Button kind="main" onClick={() => openApp("github")}>
                    Fix GitHub access
                  </Button>
                )}
                <Button
                  onClick={() => {
                    onAskAgent(
                      `This could not be sent. Put right what is wrong:\n\n${failure}`,
                    );
                    onClose();
                  }}
                >
                  Hand it to the agent
                </Button>
              </div>
            )}
          </div>
        )}
        {!failure && !step && (
          <div className="space-y-1">
            <Muted className="block">
              Everything in its folder goes along, also what you changed
              yourself. Any red or missing check, sensitive file notice, or
              conflict stops an automatic merge and asks you first.
            </Muted>
            {isHq && mayMerge && (
              <Muted className="block">
                This is Bolster HQ itself: merging it releases the update to
                everyone in the company once the checks on main pass.
              </Muted>
            )}
          </div>
        )}
      </div>
    </HqDialog>
  );
}
