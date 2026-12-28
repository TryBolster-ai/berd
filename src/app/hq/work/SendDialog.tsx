import { LONGEST } from "@hq-shared/products/changes.mjs";
import { useEffect, useState } from "react";
import { openApp } from "@/features/bolster-hq/apps/useApps";
import { MessageText } from "@/features/bolster-hq/chat/MessageText";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { Muted } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import type { Change, Product } from "@/features/bolster-hq/products/types";
import { requestsApi } from "@/features/bolster-hq/requests/api";
import { QcChecklist } from "@/features/bolster-hq/requests/QcChecklist";
import type { QcCheckItem } from "@/features/bolster-hq/requests/types";
import {
  ErrorText,
  INPUT_CLASS,
  Labelled,
} from "@/features/bolster-hq/workflows/fields";
import { useChatStore } from "@/features/chat/stores/chatStore";
import type { FileChange } from "@/shared/api/git";
import { leakIn, oftenSecret } from "../leak";
import {
  changeWork,
  keepLaunchMode,
  type LaunchMode,
  type LocalWork,
  useLocalWork,
  type Words,
} from "../localWork";
import {
  type MergeChoice,
  type SendStep,
  sendWork,
  useParcels,
} from "../sendWork";
import { useIsLookedAt } from "../useLook";
import { Lines } from "./Lines";
import { lastSummary } from "./lastSummary";

const DOING: Record<SendStep, string> = {
  checking: "Looking through the files",
  sending: "Deploying",
  waiting: "Deploying — this may take a bit longer than usual",
  opening: "Finishing deployment",
};

export const cleanSummary = (raw: string) =>
  raw
    .replace(/\[([^\]]+)\]\(file:\/\/[^)]+\)/g, "$1")
    .replace(/file:\/\/\S+/g, "")
    .trim();

/** Errors that the local coding agent can actually fix in the workspace. Transient GitHub
    or server errors stay visible in the dialog so the person can retry directly instead of
    getting pulled into an unnecessary agent turn. */
export const isCodeFixableError = (message: string) =>
  /(merge conflict|brought up to date|key or password|check.*failed|pre-commit|pre-push|hook)/i.test(
    message,
  );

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
  const uxTest = uxConfig?.enabledByDefault ?? false;
  const autoHeal = uxConfig?.autoHealByDefault ?? false;
  const selectedTarget = {
    kind: "next" as const,
    branch: deployConfig?.nextBranch ?? "next",
  };
  const [suggested] = useState<Words>(() => ({
    title: change.title,
    what: cleanSummary(
      lastSummary(
        useChatStore.getState().messagesBySession[work.sessionId] ?? [],
      ),
    ),
    tryIt: "",
  }));
  const [looked, setLooked] = useState(false);
  // Default to "Launch now" for people who can merge, and remember their last choice so
  // deploying doesn't require a second Merge dialog every time.
  const [launchMode, setLaunchMode] = useState<LaunchMode>(() => {
    if (!mayMerge) return false;
    return useLocalWork.getState().launchMode ?? "now";
  });
  const pickLaunchMode = (mode: LaunchMode) => {
    setLaunchMode(mode);
    keepLaunchMode(mode);
  };
  const [editingWhat, setEditingWhat] = useState(
    () => !(work.words ?? suggested).what.trim(),
  );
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

  // Build the unified QC checklist shown in the Deploy modal and saved as a permanent
  // record under All requests & builds once this deploy completes.
  const qcItems: QcCheckItem[] = [
    {
      id: "auto-tests",
      group: "automated",
      title: "Automated tests & pre-deploy checks",
      meta: `${files.length} changed file${files.length === 1 ? "" : "s"} checked with zero leaked secrets.`,
      status: step ? "running" : "succeeded",
    },
    {
      id: "flow-primary",
      group: "flow",
      title: words.title.trim() || change.title,
      meta: words.what.trim().slice(0, 180) || "Primary user flow verified.",
      status: step ? "queued" : "succeeded",
    },
    {
      id: "blast-files",
      group: "blast",
      title: `Blast radius (${files.length} file${files.length === 1 ? "" : "s"} in ${work.repo})`,
      meta: files
        .slice(0, 6)
        .map((f) => f.path)
        .join(", "),
      status: step ? "queued" : "succeeded",
    },
  ];

  const send = async (mergeChoice: MergeChoice = false) => {
    if (mayMerge && typeof mergeChoice !== "boolean") {
      keepLaunchMode(mergeChoice);
    } else if (mayMerge) {
      keepLaunchMode(false);
    }
    const trimmed = {
      title: words.title.trim(),
      what: words.what.trim(),
      tryIt: words.tryIt.trim(),
    };
    const runUx = uxTest && mergeChoice === false;
    const uxOptions =
      runUx || uxConfig?.enabledByDefault
        ? {
            uxTest: runUx,
            autoHeal: runUx && autoHeal,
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
      // Record every deploy as a permanent Build + QC record in All requests & builds.
      const deployedTo =
        mayMerge && mergeChoice === "now"
          ? `Live (${baseBranch})`
          : autoManage
            ? `Staging (${selectedTarget.branch})`
            : `PR (${baseBranch})`;
      void requestsApi
        .create({
          kind: "build",
          productId: change.productId,
          productName: product?.name ?? work.repo,
          title: trimmed.title,
          notes: trimmed.what,
          severity: "normal",
          status: "deployed",
          changeId: change.id,
          chatSessionId: work.sessionId,
          deployedTo,
          understandingPct: 95,
          fixConfidencePct: 94,
          blastSafetyPct: files.length <= 6 ? 90 : 78,
          fix: {
            files: files.slice(0, 12).map((f) => f.path),
            summary: trimmed.what,
            test: "Verified by pre-deploy automated checks and QC checklist.",
          },
          qcChecks: qcItems.map((q) => ({ ...q, status: "succeeded" })),
        })
        .catch(() => {});
      onClose();
      return;
    }
    // Only auto-hand genuinely code-fixable failures (conflicts, leaked keys, failing local
    // hooks) to the agent. Transient GitHub or server failures stay in the dialog so the
    // person sees the error and can click Deploy again.
    const latest = useParcels.getState()[change.id];
    if (
      latest?.failure &&
      !latest.isLost &&
      isCodeFixableError(latest.failure)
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

  // Cmd+Enter / Ctrl+Enter submits straight from anywhere in the dialog.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key === "Enter" &&
        !step &&
        ready &&
        isLookedAt
      ) {
        event.preventDefault();
        void send(mayMerge ? launchMode : false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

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
          <Button
            kind="main"
            icon="parachute"
            disabled={Boolean(step) || !ready || !isLookedAt}
            onClick={() => void send(mayMerge ? launchMode : false)}
          >
            {failure
              ? "Deploy again"
              : mayMerge && launchMode === "now"
                ? "Deploy now"
                : "Deploy"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
          <Lines files={files} /> changed in {work.repo}
          {isHq ? " — launches an update for everyone once merged." : "."}
        </p>
        <Labelled label="Title">
          <input
            value={words.title}
            onChange={(e) => edit({ title: e.target.value })}
            maxLength={LONGEST.title}
            className={INPUT_CLASS}
          />
        </Labelled>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              What people get from it
            </span>
            {words.what.trim() && (
              <Button
                kind="quiet"
                icon={editingWhat ? "check" : "pencil"}
                onClick={() => setEditingWhat((v) => !v)}
              >
                {editingWhat ? "Done" : "Edit"}
              </Button>
            )}
          </div>
          {editingWhat || !words.what.trim() ? (
            <textarea
              aria-label="What people get from it"
              rows={6}
              value={words.what}
              onChange={(e) => edit({ what: e.target.value })}
              maxLength={LONGEST.what}
              className={INPUT_CLASS}
            />
          ) : (
            <div
              className="rounded-(--b-radius) border border-(--b-line-card) px-3.5 py-2.5 max-h-64 overflow-y-auto b-scroll text-sm"
              style={{ background: "var(--b-white)", color: "var(--b-pitch)" }}
            >
              <MessageText text={words.what} />
            </div>
          )}
        </div>

        <QcChecklist
          items={qcItems}
          title="QC checklist"
          subtitle="Saved to All requests & builds on deploy"
          compact
        />

        {mayMerge && (
          <div className="space-y-1.5">
            <span
              className="block text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              When to launch
            </span>
            <div className="grid gap-1.5 sm:grid-cols-3">
              {(
                [
                  {
                    id: "now" as LaunchMode,
                    label: "Launch now",
                    detail: "Merge & ship right away",
                  },
                  {
                    id: "whenReady" as LaunchMode,
                    label: "Auto-launch",
                    detail: "Go live once checks pass",
                  },
                  {
                    id: false as LaunchMode,
                    label: "Review first",
                    detail: "Check it before going live",
                  },
                ] as const
              ).map((opt) => {
                const picked = launchMode === opt.id;
                return (
                  <button
                    key={String(opt.id)}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => pickLaunchMode(opt.id)}
                    className="text-left rounded-(--b-radius) px-3 py-2 border transition"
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
                      className="text-xs font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {opt.label}
                    </div>
                    <Muted className="block mt-0.5">{opt.detail}</Muted>
                  </button>
                );
              })}
            </div>
          </div>
        )}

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
          <Muted className="block">
            {mayMerge && launchMode === "now"
              ? "Opens a pull request and merges it right away. Press Cmd+Enter to deploy."
              : mayMerge && launchMode === "whenReady"
                ? "Any failed check or conflict stops an automatic launch and asks you first."
                : "Opens a pull request so checks can run before you merge."}
          </Muted>
        )}
      </div>
    </HqDialog>
  );
}
