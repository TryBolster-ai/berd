import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import { CodeButton } from "../code/CodeButton";
import {
  ChangeStatusPill,
  CountBadge,
  Empty,
  money,
  Muted,
  Pill,
  plural,
  useAction,
  usePersonName,
} from "../parts";
import type { Change, ChangeStatus, ProductDetail } from "../types";
import { mayBeCoded, openProduct, productApi } from "../useProducts";
import { AskForChangeDialog } from "./AskForChangeDialog";
import { CodingNow, Cost, Steps } from "./changeParts";
import { codedBy, inLine, openChange, storyOf } from "./changes";
import { History } from "./History";
import { Lessons } from "./Lessons";
import { Suggestions } from "./Suggestions";

/** Build tab: active coding sessions & live builds first, then Needs you and Up next
    side by side, followed by suggestions, history, and lessons. */
export function WorkTab({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const [asking, setAsking] = useState(false);

  const inOrder = (...statuses: ChangeStatus[]) =>
    statuses.flatMap((status) =>
      detail.changes.filter((c) => c.status === status),
    );
  const sessions = inOrder("coding", "building");
  const needsYou = inOrder("ready", "plan", "stuck");
  const queued = inLine(detail.changes);
  const planning = inOrder("planning");
  const upNextCount = queued.length + planning.length;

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
            Start coding
          </button>
        </div>
      )}

      {product.stage !== "on" && !mayBeCoded(product) && (
        <Empty
          action={
            product.mayDecide && (
              <button
                type="button"
                onClick={() => openProduct(product.id, { tab: "setup" })}
                className="b-btn b-btn-secondary"
              >
                {product.stage === "setup" ? "Go on with the setup" : "Set up"}
              </button>
            )
          }
        >
          It has no product manager yet. You can ask for changes once the setup
          is done.
        </Empty>
      )}

      {/* Coding sessions & active builds */}
      <section
        aria-label="Coding sessions"
        className="rounded-(--b-radius-card) overflow-hidden"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div
          className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="b-h text-base">Coding sessions</h2>
              {sessions.length > 0 && (
                <Pill tone="info">{sessions.length} active</Pill>
              )}
            </div>
            <Muted className="block mt-0.5">
              Each session opens with chat, Design Canvas, preview, diff, and
              terminal
            </Muted>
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
                Ask for a change
              </button>
            )}
          </div>
        </div>
        {sessions.length > 0 ? (
          <div className="divide-y divide-(--b-line-card)">
            {sessions.map((change) => (
              <SessionRow key={change.id} change={change} detail={detail} />
            ))}
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <Empty>
              Nothing is being built. A plan starts here once someone presses
              Build it.
            </Empty>
          </div>
        )}
      </section>

      {/* Needs you & Up next */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section
          aria-label="Needs you"
          className="rounded-(--b-radius-card) p-4 sm:p-5 space-y-3 min-w-0"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="b-h text-base flex items-center gap-2">
              Needs you <CountBadge count={needsYou.length} tone="info" />
            </h2>
            <Muted>Only a person can merge</Muted>
          </div>
          {needsYou.length > 0 ? (
            <div className="divide-y divide-(--b-line-card)">
              {needsYou.map((change) => (
                <WaitingRow key={change.id} change={change} detail={detail} />
              ))}
            </div>
          ) : (
            <Empty>Nothing waits for you.</Empty>
          )}
        </section>

        <section
          aria-label="Up next"
          className="rounded-(--b-radius-card) p-4 sm:p-5 space-y-3 min-w-0"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="b-h text-base flex items-center gap-2">
              Up next <CountBadge count={upNextCount} tone="plain" />
            </h2>
            <Muted>Fixes start before features</Muted>
          </div>
          {upNextCount > 0 ? (
            <div className="divide-y divide-(--b-line-card)">
              {queued.map((change, i) => (
                <QueuedRow
                  key={change.id}
                  change={change}
                  detail={detail}
                  position={i + 1}
                />
              ))}
              {planning.map((change) => (
                <QueuedRow key={change.id} change={change} detail={detail} />
              ))}
            </div>
          ) : (
            <Empty>
              Nothing is planned. Ask for a change, or pick a suggestion.
            </Empty>
          )}
        </section>
      </div>

      <Suggestions detail={detail} />
      <History detail={detail} />
      <Lessons detail={detail} />

      {asking && (
        <AskForChangeDialog
          product={product}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}

function SessionRow({
  change,
  detail,
}: {
  change: Change;
  detail: ProductDetail;
}) {
  const nameOf = usePersonName();
  const { busy, error, run } = useAction();
  const isLocal = Boolean(change.coder);
  const doneSteps = change.steps.filter((s) => s.state === "done").length;
  const totalSteps = change.steps.length;
  const currentStep =
    change.steps.find((s) => s.state === "now")?.text ??
    change.steps.at(-1)?.text;

  const meta = isLocal
    ? [
        codedBy(change, nameOf),
        change.files.length > 0
          ? `${plural(change.files.length, "file")} changed`
          : null,
        currentStep,
      ].filter(Boolean)
    : [
        `@${detail.product.handle}`,
        currentStep,
        change.costUsd > 0 ? `${money(change.costUsd)} spent` : null,
      ].filter(Boolean);

  return (
    <article className="px-4 sm:px-5 py-3.5 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium break-words">
              <button
                type="button"
                onClick={() => openChange(change)}
                className="text-left font-medium hover:underline"
                style={{ color: "var(--b-pitch)" }}
              >
                {change.title}
              </button>
            </h3>
            {isLocal ? (
              <Pill tone="info">Coding locally</Pill>
            ) : totalSteps > 0 ? (
              <Pill>
                Building · Step {Math.min(doneSteps + 1, totalSteps)}/
                {totalSteps}
              </Pill>
            ) : (
              <ChangeStatusPill change={change} />
            )}
          </div>
          <Muted className="block break-words">
            {meta.join(" · ")}
            {change.branch && (
              <>
                {meta.length > 0 ? " · " : ""}
                <span style={{ fontFamily: "var(--b-font-mono)" }}>
                  {change.branch}
                </span>
              </>
            )}
          </Muted>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isLocal ? (
            <CodeButton change={change} product={detail.product} />
          ) : (
            <button
              type="button"
              onClick={() => openChange(change)}
              className="b-btn b-btn-secondary"
            >
              Watch
            </button>
          )}
          {detail.product.mayDecide && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => productApi.stop(change))}
              className="b-btn b-btn-secondary"
            >
              Stop
            </button>
          )}
        </div>
      </div>

      {isLocal ? (
        <CodingNow change={change} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Steps steps={change.steps} />
          <Cost change={change} />
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </article>
  );
}

function WaitingRow({
  change,
  detail,
}: {
  change: Change;
  detail: ProductDetail;
}) {
  const nameOf = usePersonName();
  const action = change.status === "ready" ? "Review" : "Look";
  const passed = change.checks.filter((c) => c.state === "ok").length;
  const facts = [
    ...storyOf(change, detail, nameOf),
    ...(change.checks.length > 0
      ? [`${passed}/${change.checks.length} checks`]
      : []),
    ...(change.plan?.mustStay.length
      ? [plural(change.plan.mustStay.length, "must-keep")]
      : []),
    ...(change.costUsd > 0 ? [money(change.costUsd)] : []),
  ];

  return (
    <article className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium break-words">
            <button
              type="button"
              onClick={() => openChange(change)}
              className="text-left font-medium hover:underline"
              style={{ color: "var(--b-pitch)" }}
            >
              {change.title}
            </button>
          </h3>
          <ChangeStatusPill change={change} />
        </div>
        <Muted className="block break-words">{facts.join(" · ")}</Muted>
        {change.status === "stuck" && change.note && (
          <p className="text-xs break-words">{change.note}</p>
        )}
      </div>
      <button
        type="button"
        onClick={() => openChange(change)}
        aria-label={`${action}: ${change.title}`}
        className="b-btn b-btn-secondary max-sm:w-full shrink-0"
      >
        {action}
      </button>
    </article>
  );
}

function QueuedRow({
  change,
  detail,
  position,
}: {
  change: Change;
  detail: ProductDetail;
  position?: number;
}) {
  const nameOf = usePersonName();
  const facts = [
    ...storyOf(change, detail, nameOf),
    ...(position !== undefined ? [`Queued #${position}`] : ["Planning"]),
  ];

  return (
    <article className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <h3 className="text-sm font-medium break-words">
          <button
            type="button"
            onClick={() => openChange(change)}
            className="text-left font-medium hover:underline"
            style={{ color: "var(--b-pitch)" }}
          >
            {change.title}
          </button>
        </h3>
        <Muted className="block break-words">{facts.join(" · ")}</Muted>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {position !== undefined ? (
          <Pill>{position}</Pill>
        ) : (
          <ChangeStatusPill change={change} />
        )}
        <CodeButton change={change} product={detail.product} />
      </div>
    </article>
  );
}
