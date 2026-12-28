import { useEffect, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { requestsApi } from "../../requests/api";
import { SubmitRequestDialog } from "../../requests/SubmitRequestDialog";
import type { HqRequest } from "../../requests/types";
import { ErrorText } from "../../workflows/fields";
import { CodeButton } from "../code/CodeButton";
import {
  day,
  Empty,
  money,
  Muted,
  Pill,
  plural,
  useAction,
  usePersonName,
} from "../parts";
import type { Change, ChangeStatus, ProductDetail } from "../types";
import {
  mayBeCoded,
  openAllRequests,
  openProduct,
  openSystems,
  productApi,
  useProducts,
} from "../useProducts";
import { AskForChangeDialog } from "./AskForChangeDialog";
import { codedBy, inLine, openChange } from "./changes";
import { Lessons } from "./Lessons";

/** Build tab (Release 1010 redesign):
    1. Top 3-card strip: Master spec · Designs · Design system
    2. Unified Sessions list (Needs you, In progress, Queued, Shipped — de-emphasized checkmarks on done items)
    3. Product-scoped Bugs & feature requests list with severity pills */
export function WorkTab({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const [asking, setAsking] = useState(false);
  const [reportingBug, setReportingBug] = useState(false);
  const [productRequests, setProductRequests] = useState<HqRequest[]>([]);

  useEffect(() => {
    void requestsApi
      .list({ productId: product.id, status: "open" })
      .then((list) =>
        setProductRequests(list.filter((r) => r.kind !== "build")),
      )
      .catch(() => {});
  }, [product.id]);

  const inOrder = (...statuses: ChangeStatus[]) =>
    statuses.flatMap((status) =>
      detail.changes.filter((c) => c.status === status),
    );
  const needsYou = inOrder("ready", "plan", "stuck");
  const active = inOrder("coding", "building");
  const queued = [...inLine(detail.changes), ...inOrder("planning")];
  const shipped = inOrder("merged", "live");
  const allSessions = [...needsYou, ...active, ...queued, ...shipped];

  const openBugs = (detail.bugs ?? []).filter((b) => b.status === "open");
  const suggestions = detail.changes.filter((c) => c.status === "suggested");
  const canStartCoding = mayBeCoded(product) && product.mayDecide;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 sm:px-7 sm:py-5 space-y-4">
      {/* Mobile primary action */}
      {canStartCoding && (
        <div className="sm:hidden">
          <button
            type="button"
            onClick={() =>
              openProduct(product.id, {
                tab: "code",
                codingId: undefined,
                changeId: undefined,
                settings: false,
              })
            }
            className="b-btn b-btn-bolster w-full h-9"
          >
            New session
          </button>
        </div>
      )}

      {/* Top 3-card strip: Master spec · Designs · Design system */}
      <BuildFoundationsStrip detail={detail} />

      {/* Unified Sessions list (Needs you, In progress, Queued, Shipped) */}
      <section
        aria-label="Sessions"
        className="rounded-(--b-radius-card) overflow-hidden"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div
          className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div className="min-w-0 flex items-center gap-2">
            <h2 className="b-h text-base">Sessions</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openProduct(product.id, { tab: "chat" })}
              className="b-btn b-btn-secondary"
            >
              <FaIcon name="message" className="w-3 h-3" />
              Product chat
            </button>
            {product.stage === "on" && (
              <button
                type="button"
                onClick={() => setAsking(true)}
                className="b-btn b-btn-secondary"
              >
                <FaIcon name="plus" className="w-3 h-3" />
                Ask for change
              </button>
            )}
          </div>
        </div>
        {allSessions.length > 0 ? (
          <div className="divide-y divide-(--b-line-card)">
            {allSessions.map((change) => (
              <UnifiedSessionRow
                key={change.id}
                change={change}
                detail={detail}
              />
            ))}
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <Empty>
              No sessions yet. Start a new session to build or iterate on{" "}
              {product.name}.
            </Empty>
          </div>
        )}
      </section>

      {/* Product-scoped Bugs & feature requests */}
      <section
        aria-label="Bugs and feature requests"
        className="rounded-(--b-radius-card) overflow-hidden"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div
          className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="b-h text-base">Bugs &amp; feature requests</h2>
            <Muted className="tabular-nums">
              {productRequests.length + openBugs.length + suggestions.length}{" "}
              open
            </Muted>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setReportingBug(true)}
              className="b-btn b-btn-secondary"
            >
              <FaIcon name="plus" className="w-3 h-3" />
              Report bug / feature
            </button>
          </div>
        </div>

        {productRequests.length + openBugs.length + suggestions.length > 0 ? (
          <div className="divide-y divide-(--b-line-card)">
            {productRequests.map((req) => (
              <div
                key={req.id}
                className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={req.kind === "bug" ? "bad" : "info"}>
                      {req.kind === "bug" ? "Bug" : "Feature"}
                    </Pill>
                    <button
                      type="button"
                      onClick={() => openAllRequests(req.id)}
                      className="text-sm font-medium text-left hover:underline truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {req.title}
                    </button>
                  </div>
                  <Muted className="block tabular-nums">
                    +1 {req.votes} · {req.understandingPct}% understood ·{" "}
                    {req.posterName}
                  </Muted>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Pill
                    tone={
                      req.severity === "critical"
                        ? "bad"
                        : req.severity === "high"
                          ? "warn"
                          : "plain"
                    }
                  >
                    {req.severity.charAt(0).toUpperCase() +
                      req.severity.slice(1)}
                  </Pill>
                  <button
                    type="button"
                    onClick={() => openAllRequests(req.id)}
                    className="b-btn b-btn-secondary"
                  >
                    Open
                  </button>
                </div>
              </div>
            ))}
            {openBugs.map((bug) => (
              <div
                key={bug.id}
                className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="bad">Bug</Pill>
                    <button
                      type="button"
                      onClick={() =>
                        openProduct(product.id, {
                          tab: "health",
                          healthTab: "bugs",
                        })
                      }
                      className="text-sm font-medium text-left hover:underline truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {bug.title}
                    </button>
                  </div>
                  <Muted className="block">
                    {bug.reports > 1 ? `${bug.reports} reports` : "1 report"}
                    {bug.reportedAt ? ` · ${day(bug.reportedAt)}` : ""}
                  </Muted>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Pill
                    tone={
                      bug.stopsWork
                        ? "bad"
                        : bug.first
                          ? "warn"
                          : "plain"
                    }
                  >
                    {bug.stopsWork
                      ? "Critical"
                      : bug.first
                        ? "High"
                        : "Normal"}
                  </Pill>
                  <button
                    type="button"
                    onClick={() =>
                      openProduct(product.id, {
                        tab: "health",
                        healthTab: "bugs",
                      })
                    }
                    className="b-btn b-btn-secondary"
                  >
                    Open
                  </button>
                </div>
              </div>
            ))}
            {suggestions.map((item) => (
              <div
                key={item.id}
                className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="plain">Feature</Pill>
                    <button
                      type="button"
                      onClick={() => openChange(item)}
                      className="text-sm font-medium text-left hover:underline truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {item.title}
                    </button>
                  </div>
                  {item.problem && (
                    <Muted className="block truncate">{item.problem}</Muted>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Pill tone="plain">Normal</Pill>
                  {canStartCoding ? (
                    <CodeButton product={product} change={item} />
                  ) : (
                    <button
                      type="button"
                      onClick={() => openChange(item)}
                      className="b-btn b-btn-secondary"
                    >
                      Open
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <Empty>No open bugs or feature requests for {product.name}.</Empty>
          </div>
        )}
      </section>

      <Lessons detail={detail} />

      {asking && (
        <AskForChangeDialog
          product={product}
          onClose={() => setAsking(false)}
        />
      )}
      {reportingBug && (
        <SubmitRequestDialog
          defaultProductId={product.id}
          onClose={() => setReportingBug(false)}
          onCreated={(created) => {
            setProductRequests((prev) => [
              created,
              ...prev.filter((r) => r.id !== created.id),
            ]);
            openAllRequests(created.id);
          }}
        />
      )}
    </div>
  );
}

/** Master spec, Designs, and Design system strip at the top of Build. */
function BuildFoundationsStrip({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const screens = detail.screens ?? [];
  const keeps = detail.keeps ?? [];
  const productKeeps = product.keeps ?? { confirmed: 0, unread: 0 };
  const systems = useProducts((s) => s.home?.systems) ?? [];
  const system = systems.find((s) => s.id === product.settings?.designSystemId);
  const activeKeeps = keeps.filter((k) => !k.droppedAt);
  const unreadKeeps =
    activeKeeps.filter((k) => !k.confirmedAt).length || productKeeps.unread;
  const totalKeeps =
    activeKeeps.length || productKeeps.confirmed + productKeeps.unread;

  const specSummary = [
    totalKeeps > 0 ? plural(totalKeeps, "must-keep") : "No must-keeps yet",
    ...(unreadKeeps > 0 ? [`${unreadKeeps} to confirm`] : []),
  ].join(" · ");

  return (
    <section
      aria-label="Master spec, designs, and design system"
      className="grid grid-cols-1 md:grid-cols-3 gap-3"
    >
      <div
        className="rounded-(--b-radius-card) px-4 py-3.5 flex items-center justify-between gap-3"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div className="min-w-0">
          <div
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Master spec
          </div>
          <Muted className="block mt-0.5 truncate">{specSummary}</Muted>
        </div>
        <button
          type="button"
          onClick={() => openProduct(product.id, { tab: "spec" })}
          className="b-btn b-btn-secondary shrink-0"
        >
          Open
        </button>
      </div>

      <div
        className="rounded-(--b-radius-card) px-4 py-3.5 flex items-center justify-between gap-3"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div className="min-w-0">
          <div
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Designs
          </div>
          <Muted className="block mt-0.5 truncate">
            {plural(screens.length, "screen")} on canvas
          </Muted>
        </div>
        <button
          type="button"
          onClick={() => openProduct(product.id, { tab: "design" })}
          className="b-btn b-btn-secondary shrink-0"
        >
          Canvas
        </button>
      </div>

      <div
        className="rounded-(--b-radius-card) px-4 py-3.5 flex items-center justify-between gap-3"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div className="min-w-0">
          <div
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Design system
          </div>
          <Muted className="block mt-0.5 truncate">
            {system?.name ?? "Default"}
          </Muted>
        </div>
        <button
          type="button"
          onClick={() => openSystems(system?.id)}
          className="b-btn b-btn-secondary shrink-0"
        >
          Edit
        </button>
      </div>
    </section>
  );
}

/** Single unified row for Needs you, In progress, Queued, and Shipped sessions.
    Completed/shipped items use a de-emphasized greyed-out checkmark; only items needing
    human attention use amber pills. */
function UnifiedSessionRow({
  change,
  detail,
}: {
  change: Change;
  detail: ProductDetail;
}) {
  const nameOf = usePersonName();
  const { busy, error, run } = useAction();
  const isDone = change.status === "merged" || change.status === "live";
  const isReady = change.status === "ready";
  const isPlan = change.status === "plan";
  const isStuck = change.status === "stuck";
  const isActive = change.status === "coding" || change.status === "building";
  const isQueued = change.status === "queued" || change.status === "planning";

  const statusPill = isReady
    ? { label: "Ready to merge", tone: "warn" as const }
    : isPlan
      ? { label: "Needs approval", tone: "warn" as const }
      : isStuck
        ? { label: "Stopped", tone: "warn" as const }
        : isActive
          ? { label: "In progress", tone: "plain" as const }
          : isQueued
            ? { label: "Queued", tone: "plain" as const }
            : { label: "Shipped", tone: "plain" as const };

  const metaParts = [
    change.coder ? codedBy(change, nameOf) : null,
    change.prNumber ? `PR #${change.prNumber}` : null,
    change.files.length > 0
      ? `${plural(change.files.length, "file")} changed`
      : null,
    change.costUsd > 0 && !isDone ? `${money(change.costUsd)} spent` : null,
    isDone && change.mergedAt ? `Shipped ${day(change.mergedAt)}` : null,
  ].filter(Boolean);

  return (
    <article
      className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      style={isDone ? { opacity: 0.72 } : undefined}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          {isDone && (
            <span
              aria-hidden
              className="w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0"
              style={{
                border: "1px solid var(--b-line-input)",
                color: "var(--b-pitch-600)",
              }}
            >
              <FaIcon name="check" className="w-2.5 h-2.5" />
            </span>
          )}
          <button
            type="button"
            onClick={() => openChange(change)}
            className="text-sm text-left hover:underline truncate"
            style={{
              color: isDone ? "var(--b-pitch-600)" : "var(--b-pitch)",
              fontWeight: isDone ? 400 : 500,
            }}
          >
            {change.title}
          </button>
          <Pill tone={statusPill.tone}>{statusPill.label}</Pill>
        </div>
        {metaParts.length > 0 && (
          <Muted className={isDone ? "block pl-6" : "block"}>
            {metaParts.join(" · ")}
          </Muted>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {isReady ? (
          <button
            type="button"
            onClick={() => openChange(change)}
            className="b-btn b-btn-bolster"
          >
            Review &amp; merge
          </button>
        ) : isPlan && detail.product.mayDecide ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => productApi.buildIt(change))}
            className="b-btn b-btn-secondary"
          >
            Approve &amp; build
          </button>
        ) : isActive ? (
          <button
            type="button"
            onClick={() => openChange(change)}
            className="b-btn b-btn-secondary"
          >
            Resume
          </button>
        ) : isDone ? (
          <button
            type="button"
            onClick={() => openChange(change)}
            className="b-btn b-btn-secondary"
          >
            Open
          </button>
        ) : mayBeCoded(detail.product) && detail.product.mayDecide ? (
          <CodeButton product={detail.product} change={change} />
        ) : (
          <button
            type="button"
            onClick={() => openChange(change)}
            className="b-btn b-btn-secondary"
          >
            Open
          </button>
        )}
      </div>
    </article>
  );
}
