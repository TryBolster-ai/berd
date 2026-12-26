import { LONGEST } from "@hq-shared/products/changes.mjs";
import { useState } from "react";
import { openApp } from "@/features/bolster-hq/apps/useApps";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { Muted, useAction } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import type {
  Change,
  DeployTargetChoice,
  Product,
} from "@/features/bolster-hq/products/types";
import { productApi } from "@/features/bolster-hq/products/useProducts";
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
  product,
  change,
  work,
  baseBranch,
  files,
  isHq = false,
  mayMerge = true,
  onClose,
  onAskAgent,
}: {
  product?: Product;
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
  const deployConfig = product?.settings.deploy;
  const autoManage = Boolean(deployConfig?.autoManage);
  const uxConfig = product?.settings.uxTesting;
  const [uxTest, setUxTest] = useState(
    () => uxConfig?.enabledByDefault ?? true,
  );
  const [autoHeal, setAutoHeal] = useState(
    () => uxConfig?.autoHealByDefault ?? false,
  );
  const [selectedTarget, setSelectedTarget] = useState<DeployTargetChoice>(
    () => ({
      kind: "next",
      branch: deployConfig?.nextBranch ?? "next",
    }),
  );
  const {
    busy: creatingRelease,
    error: releaseError,
    run: runCreateRelease,
  } = useAction();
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

  const deployOptions: Array<{
    key: string;
    choice: DeployTargetChoice;
    label: string;
    branch: string;
    detail: string;
  }> =
    autoManage && deployConfig
      ? [
          {
            key: "next",
            choice: { kind: "next", branch: deployConfig.nextBranch },
            label: "Next (default)",
            branch: deployConfig.nextBranch,
            detail: "One-way testing ground",
          },
          {
            key: "staging",
            choice: { kind: "staging", branch: deployConfig.stagingBranch },
            label: "Staging",
            branch: deployConfig.stagingBranch,
            detail: `Auto-rolls up into ${deployConfig.nextBranch}`,
          },
          {
            key: "live",
            choice: { kind: "live", branch: deployConfig.liveBranch },
            label: "Live",
            branch: deployConfig.liveBranch,
            detail: `Auto-rolls up into ${deployConfig.stagingBranch} & ${deployConfig.nextBranch}`,
          },
          ...(deployConfig.releaseTargets ?? []).map((target) => ({
            key: `release:${target.id}`,
            choice: {
              kind: "release" as const,
              branch: target.branch,
              targetId: target.id,
            },
            label: target.name,
            branch: target.branch,
            detail: target.endpointUrl || "Isolated release branch",
          })),
        ]
      : [];

  const activeKey =
    selectedTarget.kind === "release" && selectedTarget.targetId
      ? `release:${selectedTarget.targetId}`
      : selectedTarget.kind;

  const createRelease = () => {
    if (!product) return;
    void runCreateRelease(async () => {
      const res = await productApi.createReleaseTarget(product.id, {});
      setSelectedTarget({
        kind: "release",
        branch: res.target.branch,
        targetId: res.target.id,
      });
    });
  };

  const send = async (mergeChoice: MergeChoice = false) => {
    const trimmed = {
      title: words.title.trim(),
      what: words.what.trim(),
      tryIt: words.tryIt.trim(),
    };
    const uxOptions =
      product?.settings.uxTesting || !uxTest || autoHeal
        ? {
            uxTest,
            autoHeal: uxTest && autoHeal,
            onUxReviewPrompt: onAskAgent,
          }
        : undefined;
    const ok =
      autoManage || uxOptions
        ? await sendWork(
            change,
            trimmed,
            baseBranch,
            looked ? secret : [],
            mergeChoice,
            autoManage ? selectedTarget : undefined,
            uxOptions,
          )
        : await sendWork(
            change,
            trimmed,
            baseBranch,
            looked ? secret : [],
            mergeChoice,
          );
    if (ok) {
      onClose();
      return;
    }
    // Never leave the person staring at a fixable Deploy error — hand it straight to
    // the active coding agent automatically so it resolves the issue in the background.
    const latest = useParcels.getState()[change.id];
    if (
      latest?.failure &&
      !latest.isLost &&
      !/(403|401|personal access token|resource not accessible|permission)/i.test(
        latest.failure,
      )
    ) {
      onClose();
      onAskAgent(
        `Deploy hit a problem and needs an automatic fix:\n\n${latest.failure}\n\nResolve this cleanly right now (bring any conflicting files up to date with latest ${baseBranch}, run checks, and finish without asking me).`,
      );
    }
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
        {autoManage && deployConfig && (
          <div className="space-y-2 rounded-(--b-radius) p-3 border border-(--b-line-card)">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className="text-xs font-medium"
                style={{ color: "var(--b-pitch)" }}
              >
                Deploy target
              </span>
              {product?.mayDecide && (
                <Button
                  kind="quiet"
                  icon="plus"
                  disabled={creatingRelease || Boolean(step)}
                  onClick={createRelease}
                >
                  New release-{deployConfig.nextReleaseNumber}
                </Button>
              )}
            </div>
            <div className="grid gap-1.5 sm:grid-cols-3">
              {deployOptions.map((opt) => {
                const picked = activeKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => setSelectedTarget(opt.choice)}
                    className="text-left rounded-(--b-radius) px-2.5 py-2 border transition"
                    style={
                      picked
                        ? {
                            borderColor: "var(--b-focus)",
                            background: "var(--b-selected-bg)",
                          }
                        : {
                            borderColor: "var(--b-line-card)",
                            background: "var(--b-white)",
                          }
                    }
                  >
                    <div
                      className="text-xs font-medium truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {opt.label}{" "}
                      <span
                        className="font-normal"
                        style={{ color: "var(--b-pitch-600)" }}
                      >
                        ({opt.branch})
                      </span>
                    </div>
                    <Muted className="block truncate mt-0.5">
                      {opt.detail}
                    </Muted>
                  </button>
                );
              })}
            </div>
            <ErrorText>{releaseError}</ErrorText>
          </div>
        )}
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
        <div className="space-y-2 rounded-(--b-radius) p-3 border border-(--b-line-card)">
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={uxTest}
              onChange={(e) => setUxTest(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
                Run automated UX review on live preview
              </span>
              <Muted className="block mt-0.5">
                Diffs this deploy against its target branch, walks affected User
                Flows in the live preview, and records video + annotated
                screenshots.
              </Muted>
            </span>
          </label>
          {uxTest && (
            <label className="flex items-start gap-2 text-sm pl-6 cursor-pointer">
              <input
                type="checkbox"
                checked={autoHeal}
                onChange={(e) => setAutoHeal(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span
                  className="font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  Auto-heal discovered UX issues
                </span>
                <Muted className="block mt-0.5">
                  Automatically fixes UX confusion, bugs, inconsistency, or
                  clutter found during the walkthrough and re-verifies.
                </Muted>
              </span>
            </label>
          )}
        </div>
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
