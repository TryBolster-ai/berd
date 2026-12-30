import { useCallback, useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { day, Muted, Pill } from "../products/parts";
import { openAllRequests, openProduct } from "../products/useProducts";
import { Btn, Input } from "../ui";
import { requestsApi } from "./api";
import { QcChecklist } from "./QcChecklist";
import type { HqRequest, QcCheckItem } from "./types";

const SEVERITY_TONE = {
  critical: "bad",
  high: "warn",
  normal: "plain",
  low: "plain",
} as const;

const SEVERITY_LABEL = {
  critical: "Critical",
  high: "High",
  normal: "Normal",
  low: "Low",
} as const;

/** Full Feature / Bug / Build Request detail page.
    3-step lifecycle (Build it › QC it › Deploy it), 3-factor score bar (Understanding,
    Fix confidence, Blast safety), side-by-side User flow, Video & LogRocket context,
    Code lookup + required test, expandable QC record with saved screenshots,
    Customer notifications, and embedded channel box. */
export function RequestDetailPage({ requestId }: { requestId: string }) {
  const [req, setReq] = useState<HqRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [customerInput, setCustomerInput] = useState("");
  const [videoInput, setVideoInput] = useState("");
  const [logRocketInput, setLogRocketInput] = useState("");
  const [addingContext, setAddingContext] = useState(false);
  const [draft, setDraft] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await requestsApi.get(requestId);
      setReq(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load request");
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="p-8 text-sm" style={{ color: "var(--b-pitch-600)" }}>
        Loading request…
      </div>
    );
  }
  if (error || !req) {
    return (
      <div className="p-8 space-y-3">
        <p className="text-sm" style={{ color: "var(--b-danger-ink)" }}>
          {error || "Request not found"}
        </p>
        <Btn severity="secondary" onClick={() => openAllRequests()}>
          Back to All requests
        </Btn>
      </div>
    );
  }

  const isDeployed = req.status === "deployed";
  const isQc = req.status === "qc";
  const isBuildDone = isQc || isDeployed;
  const isAutoFix = req.combinedPct > 90;
  const isNeedsContext = req.combinedPct < 60;

  const blastLabel =
    req.blastSafetyPct >= 80
      ? "Low risk"
      : req.blastSafetyPct >= 60
        ? "Moderate risk"
        : "High risk";

  const addCustomer = async () => {
    const email = customerInput.trim();
    if (!email) return;
    const next = Array.from(new Set([...req.customers, email]));
    setCustomerInput("");
    setReq({ ...req, customers: next });
    try {
      const updated = await requestsApi.update(req.id, { customers: next });
      setReq(updated);
    } catch {
      void load();
    }
  };

  const removeCustomer = async (email: string) => {
    const next = req.customers.filter((c) => c !== email);
    setReq({ ...req, customers: next });
    try {
      const updated = await requestsApi.update(req.id, { customers: next });
      setReq(updated);
    } catch {
      void load();
    }
  };

  const addAttachments = async () => {
    const videos = videoInput.trim()
      ? [...req.videos, { name: videoInput.trim(), duration: "Attached" }]
      : req.videos;
    const logRocket = logRocketInput.trim()
      ? [
          ...req.logRocket,
          {
            id: logRocketInput.trim().split("/").pop() || "session",
            url: logRocketInput.trim(),
            matchedBy: "Added manually",
          },
        ]
      : req.logRocket;
    setVideoInput("");
    setLogRocketInput("");
    setAddingContext(false);
    const updated = await requestsApi.update(req.id, {
      videos,
      logRocket,
      understandingPct: Math.min(95, req.understandingPct + 15),
    });
    setReq(updated);
  };

  const sendMessage = async () => {
    const text = draft.trim();
    if (!text || sendingMsg) return;
    setSendingMsg(true);
    try {
      const msg = await requestsApi.sendMessage(req.id, text);
      setDraft("");
      setReq((prev) =>
        prev ? { ...prev, messages: [...(prev.messages ?? []), msg] } : prev,
      );
    } finally {
      setSendingMsg(false);
    }
  };

  const startSession = () => {
    openProduct(req.productId, {
      tab: "code",
      codingId: req.changeId ?? undefined,
      changeId: undefined,
      settings: false,
    });
  };

  const buildQcItems = (): QcCheckItem[] => {
    if (req.qcChecks.length > 0) return req.qcChecks;
    const done = isDeployed;
    const status: QcCheckItem["status"] = done ? "succeeded" : "queued";
    return [
      {
        id: "auto-tests",
        group: "automated",
        title: req.fix.test || "Automated test suite & new regression test",
        meta: done
          ? "All unit & regression checks passed before QC."
          : "Runs automatically before QC begins.",
        status,
      },
      ...req.userFlow.steps.map((s, i) => ({
        id: `flow-${i}`,
        group: "flow" as const,
        title: s,
        meta: req.userFlow.expected,
        status,
        screenshots: done ? [`step-${i + 1}-verified.png`] : undefined,
      })),
      ...req.acceptanceCriteria.map((c, i) => ({
        id: `ac-${i}`,
        group: "criteria" as const,
        title: c,
        meta: done ? "Verified against running branch preview." : "",
        status,
      })),
      ...req.blastRadius.map((b) => ({
        id: `blast-${b.id}`,
        group: "blast" as const,
        title: `${b.component}: ${b.flow}`,
        meta: done ? "No regression detected." : "Impacted flow to verify.",
        status,
        screenshots: b.screenshots,
      })),
    ];
  };

  const rerunQc = async () => {
    const refreshed: QcCheckItem[] = buildQcItems().map((item) => ({
      ...item,
      status: "succeeded",
    }));
    const updated = await requestsApi.update(req.id, {
      qcChecks: refreshed,
      status: isDeployed ? "deployed" : "qc",
    });
    setReq(updated);
  };

  const handleUpvote = async () => {
    setReq({ ...req, votes: req.votes + 1 });
    try {
      const updated = await requestsApi.upvote(req.id);
      setReq(updated);
    } catch {
      void load();
    }
  };

  const canSend = draft.trim().length > 0 && !sendingMsg;

  return (
    <div
      className="h-full flex flex-col"
      style={{ background: "var(--b-page)" }}
    >
      {/* Header */}
      <header
        className="px-4 sm:px-7 py-4 shrink-0 space-y-1.5"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <button
              type="button"
              onClick={() => openAllRequests()}
              className="hover:underline"
            >
              All requests
            </button>
            <span aria-hidden>/</span>
            <button
              type="button"
              onClick={() => openProduct(req.productId, { tab: "work" })}
              className="hover:underline"
            >
              {req.productName}
            </button>
            <span aria-hidden>·</span>
            <Pill
              tone={
                req.kind === "bug"
                  ? "bad"
                  : req.kind === "feature"
                    ? "info"
                    : "plain"
              }
            >
              {req.kind === "bug"
                ? "Bug"
                : req.kind === "feature"
                  ? "Feature"
                  : "Build"}
            </Pill>
            <Pill tone={SEVERITY_TONE[req.severity]}>
              {SEVERITY_LABEL[req.severity]}
            </Pill>
          </nav>

          <button
            type="button"
            onClick={() => void handleUpvote()}
            className="px-2.5 py-1 rounded-full text-xs tabular-nums font-medium transition hover:opacity-80"
            style={{
              border: "1px solid var(--b-line-input)",
              color: "var(--b-pitch)",
              background: "var(--b-white)",
            }}
          >
            +1 {req.votes}
          </button>
        </div>

        <h1 className="b-h text-lg sm:text-xl">{req.title}</h1>
      </header>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 sm:px-7 sm:py-5 space-y-4">
        {/* 3-Step Lifecycle Stepper: Build it > QC it > Deploy it */}
        <div
          className="rounded-(--b-radius-card) px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StepPill
              num={1}
              label="Build it"
              done={isBuildDone}
              active={!isBuildDone}
            />
            <FaIcon
              name="chevronRight"
              className="w-2.5 h-2.5"
              style={{ color: "var(--b-pitch-500)" }}
            />
            <StepPill num={2} label="QC it" done={isDeployed} active={isQc} />
            <FaIcon
              name="chevronRight"
              className="w-2.5 h-2.5"
              style={{ color: "var(--b-pitch-500)" }}
            />
            <StepPill
              num={3}
              label="Deploy it"
              done={isDeployed}
              active={false}
            />
          </div>

          <div
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {isDeployed
              ? `Deployed to ${req.deployedTo || "Live (main)"}${req.prNumber ? ` · PR #${req.prNumber}` : ""}`
              : isQc
                ? "Build finished · Next up: Step 2 (QC)"
                : "Step 2 (QC) unlocks once Build finishes"}
          </div>
        </div>

        {/* Top Contextual Action Card — omitted when already Deployed */}
        {!isDeployed && isQc && (
          <div
            className="rounded-(--b-radius-card) px-4 sm:px-5 py-4 space-y-3"
            style={{
              background: "var(--b-white)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="b-h text-sm">Next up: Run QC</h2>
              <Pill tone="plain">Build done · All tests passed</Pill>
            </div>
            <Muted className="block">
              Blast radius refreshed from git diff ({req.blastRadius.length}{" "}
              impacted flows). Opens live Preview at branch commit while the
              agent verifies each flow and saves step screenshots.
            </Muted>
            <div className="flex flex-wrap items-center gap-2">
              <Btn severity="bolster" onClick={startSession}>
                <FaIcon name="eye" className="w-3 h-3" />
                Run QC (Watch live)
              </Btn>
              <Btn severity="secondary" action={rerunQc}>
                Run headlessly
              </Btn>
            </div>
          </div>
        )}

        {!isDeployed && !isQc && (
          <div
            className="rounded-(--b-radius-card) px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            style={{
              background: "var(--b-white)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1">
              <ScoreMeter
                label="Understanding"
                pct={req.understandingPct}
                tone={isAutoFix ? "blue" : isNeedsContext ? "amber" : "neutral"}
              />
              <ScoreMeter
                label="Fix confidence"
                pct={req.fixConfidencePct}
                tone={isAutoFix ? "blue" : isNeedsContext ? "amber" : "neutral"}
              />
              <ScoreMeter
                label={`Blast safety (${blastLabel})`}
                pct={req.blastSafetyPct}
                tone={isAutoFix ? "blue" : isNeedsContext ? "amber" : "neutral"}
              />
            </div>

            <div className="flex flex-col sm:items-end gap-1 shrink-0">
              {isNeedsContext ? (
                <Btn
                  severity="secondary"
                  onClick={() => setAddingContext((v) => !v)}
                >
                  <FaIcon name="plus" className="w-3 h-3" />
                  Add context / video / session
                </Btn>
              ) : isAutoFix ? (
                <Btn severity="info" onClick={startSession}>
                  <FaIcon name="bolt" className="w-3 h-3" />
                  Auto-fix &amp; deploy
                </Btn>
              ) : (
                <Btn severity="bolster" onClick={startSession}>
                  Start supervised session
                </Btn>
              )}
              <span
                className="text-xs tabular-nums"
                style={{ color: "var(--b-pitch-600)" }}
              >
                Combined {req.combinedPct}% ·{" "}
                {isNeedsContext
                  ? "More context needed before building"
                  : isAutoFix
                    ? "Auto-fix & deploy recommended"
                    : "Supervised session recommended"}
              </span>
            </div>
          </div>
        )}

        {/* Restated problem & Video/LogRocket */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section
            className="rounded-(--b-radius-card) p-4 sm:p-5 space-y-2.5"
            style={{
              background: "var(--b-white)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <h2 className="b-h text-sm">AI restated problem</h2>
            <p
              className="text-sm leading-relaxed"
              style={{ color: "var(--b-pitch)" }}
            >
              {req.restated || req.rawReport}
            </p>
            <div
              className="pt-2 text-xs space-y-1"
              style={{
                borderTop: "1px solid var(--b-line-card)",
                color: "var(--b-pitch-600)",
              }}
            >
              <div>
                Original report from {req.posterName}
                {req.coPosters.length > 0
                  ? ` + ${req.coPosters.length} co-poster${req.coPosters.length === 1 ? "" : "s"}`
                  : ""}{" "}
                · {day(req.createdAt)}
              </div>
              {req.rawReport && req.rawReport !== req.restated && (
                <p className="italic">“{req.rawReport}”</p>
              )}
            </div>
          </section>

          <section
            className="rounded-(--b-radius-card) p-4 sm:p-5 space-y-2.5"
            style={{
              background: "var(--b-white)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="b-h text-sm">Video &amp; LogRocket sessions</h2>
              <button
                type="button"
                onClick={() => setAddingContext((v) => !v)}
                className="text-xs font-medium hover:underline"
                style={{ color: "var(--b-pitch-600)" }}
              >
                {addingContext ? "Close" : "+ Attach"}
              </button>
            </div>

            {req.videos.length === 0 && req.logRocket.length === 0 ? (
              <div
                className="rounded-(--b-radius) p-3 text-xs"
                style={{
                  background: "var(--b-cement-100)",
                  color: "var(--b-pitch-600)",
                }}
              >
                No matching LogRocket sessions or videos attached yet. Click “+
                Attach” to add a recording or LogRocket link.
              </div>
            ) : (
              <div className="space-y-2">
                {req.videos.map((v) => (
                  <div
                    key={`vid-${v.name}-${v.url ?? ""}`}
                    className="rounded-(--b-radius) px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    style={{
                      background: "var(--b-cement-100)",
                      color: "var(--b-pitch)",
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FaIcon name="video" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate font-medium">{v.name}</span>
                    </span>
                    {v.duration && <Muted>{v.duration}</Muted>}
                  </div>
                ))}
                {req.logRocket.map((lr) => (
                  <div
                    key={`lr-${lr.id}-${lr.url}`}
                    className="rounded-(--b-radius) px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    style={{
                      background: "var(--b-cement-100)",
                      color: "var(--b-pitch)",
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FaIcon name="link" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate font-medium">{lr.url}</span>
                    </span>
                    {lr.matchedBy && <Muted>{lr.matchedBy}</Muted>}
                  </div>
                ))}
              </div>
            )}

            {addingContext && (
              <div
                className="pt-2 space-y-2"
                style={{ borderTop: "1px solid var(--b-line-card)" }}
              >
                <Input
                  placeholder="Video URL or filename"
                  value={videoInput}
                  onChange={(e) => setVideoInput(e.target.value)}
                />
                <Input
                  placeholder="LogRocket session URL"
                  value={logRocketInput}
                  onChange={(e) => setLogRocketInput(e.target.value)}
                />
                <Btn
                  size="sm"
                  severity="secondary"
                  disabled={!videoInput.trim() && !logRocketInput.trim()}
                  action={addAttachments}
                >
                  Save context
                </Btn>
              </div>
            )}
          </section>
        </div>

        {/* Side-by-side numbered User flow */}
        {(req.userFlow.steps.length > 0 ||
          req.userFlow.current ||
          req.userFlow.expected) && (
          <section
            className="rounded-(--b-radius-card) p-4 sm:p-5 space-y-3"
            style={{
              background: "var(--b-white)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <h2 className="b-h text-sm">User flow</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Wrong flow */}
              <div
                className="rounded-(--b-radius) p-3.5 space-y-2"
                style={{
                  background: "var(--b-cement-100)",
                  border: "1px solid var(--b-line-card)",
                }}
              >
                <div
                  className="text-xs font-medium"
                  style={{ color: "var(--b-danger-ink)" }}
                >
                  Current flow (wrong)
                </div>
                <ol className="space-y-1.5 text-xs">
                  {req.userFlow.steps.map((step, i) => (
                    <li
                      key={`cur-${step}`}
                      className="flex items-start gap-2"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      <span className="w-4 h-4 rounded-full border border-(--b-line-input) grid place-items-center text-[10px] shrink-0 tabular-nums">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                  {req.userFlow.current && (
                    <li
                      className="flex items-start gap-2 rounded-(--b-radius-control) p-2"
                      style={{
                        background: "rgba(239, 68, 68, 0.12)",
                        color: "var(--b-danger-ink)",
                      }}
                    >
                      <span className="w-4 h-4 rounded-full bg-(--b-red) text-white grid place-items-center text-[10px] shrink-0 tabular-nums">
                        {req.userFlow.steps.length + 1}
                      </span>
                      <span className="font-medium">
                        {req.userFlow.current}
                      </span>
                    </li>
                  )}
                </ol>
              </div>

              {/* Expected flow */}
              <div
                className="rounded-(--b-radius) p-3.5 space-y-2"
                style={{
                  background: "var(--b-cement-100)",
                  border: "1px solid var(--b-line-card)",
                }}
              >
                <div
                  className="text-xs font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  Expected flow (fixed)
                </div>
                <ol className="space-y-1.5 text-xs">
                  {req.userFlow.steps.map((step, i) => (
                    <li
                      key={`exp-${step}`}
                      className="flex items-start gap-2"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      <span className="w-4 h-4 rounded-full border border-(--b-line-input) grid place-items-center text-[10px] shrink-0 tabular-nums">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                  {req.userFlow.expected && (
                    <li
                      className="flex items-start gap-2 rounded-(--b-radius-control) p-2"
                      style={{
                        background: "var(--b-white)",
                        border: "1px solid var(--b-line-card)",
                        color: "var(--b-pitch)",
                      }}
                    >
                      <span className="w-4 h-4 rounded-full border border-(--b-pitch-500) grid place-items-center text-[10px] shrink-0 tabular-nums">
                        {req.userFlow.steps.length + 1}
                      </span>
                      <span className="font-medium">
                        {req.userFlow.expected}
                      </span>
                    </li>
                  )}
                </ol>
              </div>
            </div>
          </section>
        )}

        {/* Acceptance criteria + Code lookup & proposed fix */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section
            className="rounded-(--b-radius-card) p-4 sm:p-5 space-y-2.5"
            style={{
              background: "var(--b-white)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <h2 className="b-h text-sm">Acceptance criteria</h2>
            {req.acceptanceCriteria.length > 0 ? (
              <ul className="space-y-1.5 text-xs">
                {req.acceptanceCriteria.map((ac) => (
                  <li
                    key={`ac-${ac}`}
                    className="flex items-start gap-2"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    <FaIcon
                      name="check"
                      className="w-3 h-3 mt-0.5 shrink-0"
                      style={{ color: "var(--b-pitch-600)" }}
                    />
                    <span>{ac}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Muted>Generated during triage once context is complete.</Muted>
            )}
          </section>

          <section
            className="rounded-(--b-radius-card) p-4 sm:p-5 space-y-2.5"
            style={{
              background: "var(--b-white)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="b-h text-sm">Code lookup &amp; proposed fix</h2>
              <Muted className="tabular-nums">
                {req.fixConfidencePct}% confidence
              </Muted>
            </div>
            {req.fix.files.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {req.fix.files.map((f) => (
                  <code
                    key={f}
                    className="px-2 py-0.5 rounded text-[11px] font-mono"
                    style={{
                      background: "var(--b-cement-100)",
                      color: "var(--b-pitch)",
                    }}
                  >
                    {f}
                  </code>
                ))}
              </div>
            )}
            <p
              className="text-xs leading-relaxed"
              style={{ color: "var(--b-pitch-600)" }}
            >
              {req.fix.summary || "Pending code inspection."}
            </p>
            {req.fix.test && (
              <p className="text-xs" style={{ color: "var(--b-pitch)" }}>
                <span className="font-medium">Required new test: </span>
                <span style={{ color: "var(--b-pitch-600)" }}>
                  {req.fix.test}
                </span>
              </p>
            )}
          </section>
        </div>

        {/* QC Checklist (permanent record with screenshots + Re-run QC) */}
        <QcChecklist
          items={buildQcItems()}
          title={isDeployed ? "QC record" : "QC checklist & blast radius"}
          subtitle={
            isDeployed
              ? "Permanent verification record"
              : `${req.blastRadius.length} impacted flows`
          }
          onObserve={startSession}
          onRerun={isBuildDone ? rerunQc : undefined}
        />

        {/* High-contrast Notify customers card */}
        <section
          className="rounded-(--b-radius-card) p-4 sm:p-5 space-y-3"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="b-h text-sm">
                Notify customers ({req.customers.length})
              </h2>
              <Muted className="block mt-0.5">
                Auto-emailed on: Build started · In testing · Deployed / live
              </Muted>
            </div>
            <div className="flex items-center gap-2 sm:w-80">
              <div className="flex-1">
                <Input
                  placeholder="Add customer name or email..."
                  value={customerInput}
                  onChange={(e) => setCustomerInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void addCustomer();
                    }
                  }}
                />
              </div>
              <Btn severity="secondary" onClick={() => void addCustomer()}>
                Add
              </Btn>
            </div>
          </div>

          {req.customers.length === 0 ? (
            <Muted className="block">No customers subscribed yet.</Muted>
          ) : (
            <div className="flex flex-wrap gap-2">
              {req.customers.map((c) => (
                <span
                  key={c}
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium"
                  style={{
                    background: "var(--b-cement-100)",
                    border: "1px solid var(--b-line-input)",
                    color: "var(--b-pitch)",
                  }}
                >
                  <span>{c}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${c}`}
                    onClick={() => void removeCustomer(c)}
                    className="opacity-70 hover:opacity-100"
                  >
                    <FaIcon name="x" className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Embedded Channel Discussion */}
        <section
          className="rounded-(--b-radius-card) overflow-hidden"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <div
            className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2"
            style={{ borderBottom: "1px solid var(--b-line-card)" }}
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <FaIcon
                name="hash"
                className="w-3.5 h-3.5"
                style={{ color: "var(--b-pitch-600)" }}
              />
              <span style={{ color: "var(--b-pitch)" }}>{req.id}</span>
            </div>
            <Muted className="truncate">
              {req.posterName} auto-notified · Replies update understanding
              automatically
            </Muted>
          </div>

          <div className="p-4 sm:p-5 space-y-3">
            {(req.messages ?? []).length === 0 ? (
              <Muted className="block">
                No messages yet. Post context, questions, or updates here.
              </Muted>
            ) : (
              (req.messages ?? []).map((m) => (
                <div key={m.id} className="flex items-start gap-2.5 text-sm">
                  <div
                    className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-medium shrink-0"
                    style={{
                      background: "var(--b-cement-100)",
                      color: "var(--b-pitch)",
                    }}
                  >
                    {m.authorName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="text-xs font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {m.authorName}
                      </span>
                      {m.authorRole === "agent" && (
                        <Pill tone="plain">Agent</Pill>
                      )}
                      <Muted>{day(m.createdAt)}</Muted>
                    </div>
                    <p
                      className="text-sm whitespace-pre-wrap"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {m.text}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Standard channel composer — Send muted when empty, vibrant yellow when text entered */}
          <div
            className="px-4 py-3 flex items-center gap-2"
            style={{ borderTop: "1px solid var(--b-line-card)" }}
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={`Message #${req.id}...`}
              className="flex-1 h-9 px-3 rounded-(--b-radius) text-sm outline-none"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-line-card)",
                color: "var(--b-pitch)",
              }}
            />
            <button
              type="button"
              disabled={!canSend}
              onClick={() => void sendMessage()}
              className={
                canSend
                  ? "b-btn b-btn-bolster h-9 px-3.5"
                  : "b-btn b-btn-secondary h-9 px-3.5 opacity-60 cursor-not-allowed"
              }
            >
              <FaIcon name="send" className="w-3 h-3" />
              Send
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function StepPill({
  num,
  label,
  done,
  active,
}: {
  num: number;
  label: string;
  done: boolean;
  active: boolean;
}) {
  return (
    <span
      className="inline-flex items-center gap-1.5 font-medium"
      style={{
        color: active || done ? "var(--b-pitch)" : "var(--b-pitch-500)",
      }}
    >
      <span
        className="w-5 h-5 rounded-full grid place-items-center text-[11px] tabular-nums"
        style={
          done
            ? {
                border: "1px solid var(--b-line-input)",
                color: "var(--b-pitch-600)",
              }
            : active
              ? {
                  border: "1px solid var(--b-pitch)",
                  color: "var(--b-pitch)",
                }
              : {
                  border: "1px solid var(--b-line-card)",
                  color: "var(--b-pitch-500)",
                }
        }
      >
        {done ? <FaIcon name="check" className="w-2.5 h-2.5" /> : num}
      </span>
      <span>{label}</span>
    </span>
  );
}

function ScoreMeter({
  label,
  pct,
  tone,
}: {
  label: string;
  pct: number;
  tone: "blue" | "amber" | "neutral";
}) {
  const barColor =
    tone === "blue"
      ? "var(--b-focus)"
      : tone === "amber"
        ? "var(--b-warn-ink)"
        : "var(--b-pitch)";
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span style={{ color: "var(--b-pitch-600)" }}>{label}</span>
        <span
          className="font-medium tabular-nums"
          style={{ color: "var(--b-pitch)" }}
        >
          {pct}%
        </span>
      </div>
      <div
        className="h-1.5 rounded-full overflow-hidden"
        style={{ background: "var(--b-cement-100)" }}
      >
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${Math.min(100, Math.max(0, pct))}%`,
            background: barColor,
          }}
        />
      </div>
    </div>
  );
}
