import { lacksManager } from "@hq-shared/products/changes.mjs";
import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import { CodeButton } from "../code/CodeButton";
import { ChangeStatusPill, Muted, useAction, usePersonName } from "../parts";
import { sentence } from "../setup/pieces";
import type { Change, ProductDetail } from "../types";
import { productApi, useAllPaused } from "../useProducts";
import {
  CheckLines,
  CodingNow,
  Cost,
  DropForm,
  GitHubButton,
  MockupButton,
  PressedBy,
  Steps,
} from "./changeParts";
import { limitOf, openChange, pausedBecause, waitsFor } from "./changes";
import { HowDialog } from "./HowDialog";

/** One change as a card: what it is, how far it is and what a person can do about it.
    A change comes up in the chat more than once. Only the newest card has its buttons,
    and an earlier one (`past`) shows the plan and who pressed Build it, so that nobody
    acts on what has moved on since. HQ keeps only the newest plan, so a card from before
    that one (`replaced`) says so instead of showing what was not proposed there. */
export function PlanCard({
  change,
  detail,
  past = false,
  replaced = false,
}: {
  change: Change;
  detail: ProductDetail;
  past?: boolean;
  replaced?: boolean;
}) {
  return (
    <article
      aria-label={change.title}
      className="rounded-(--b-radius) p-4 space-y-3 max-w-2xl min-w-0"
      style={{
        background: "var(--b-page)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <h3
          className="text-sm font-medium min-w-0"
          style={{ color: "var(--b-pitch)" }}
        >
          {change.title}
        </h3>
        {past ? (
          !replaced && <PressedBy change={change} />
        ) : (
          <ChangeStatusPill change={change} />
        )}
      </div>
      {past && replaced ? (
        <Muted className="block">
          This plan was replaced. The new one is further down.
        </Muted>
      ) : past ? (
        <>
          <PlanText change={change} />
          <MockupButton detail={detail} mockupId={change.mockupId} />
        </>
      ) : (
        <PlanBody change={change} detail={detail} />
      )}
    </article>
  );
}

/** Everything in the card under its title. The change's own page shows it as well, with
    `inFull`, where a button that opens that same page would do nothing. */
export function PlanBody({
  change,
  detail,
  inFull = false,
}: {
  change: Change;
  detail: ProductDetail;
  inFull?: boolean;
}) {
  const allPaused = useAllPaused();
  const { status } = change;
  const waits =
    status === "queued" || (status === "planning" && !change.steps.length);
  const works = !waits && ["planning", "building", "coding"].includes(status);
  // By then the plan has been agreed. What counts is whether the result holds up.
  if (status === "ready")
    return (
      <>
        <CheckLines checks={change.checks} />
        <Actions change={change} detail={detail} inFull={inFull} />
      </>
    );
  return (
    <>
      <PlanText change={change} />
      <PressedBy change={change} />
      {waits && <Muted>{waitsFor(change, detail, allPaused)}</Muted>}
      {/* A person who codes with their own agent costs HQ nothing. */}
      {works &&
        (change.coder ? (
          <CodingNow change={change} />
        ) : (
          <>
            <Steps steps={change.steps} />
            <Cost change={change} />
          </>
        ))}
      {status === "stuck" && (
        <>
          <p className="flex items-start gap-2 text-sm">
            <FaIcon
              name="warning"
              className="w-3.5 h-3.5 mt-1 shrink-0"
              style={{ color: "var(--b-danger-ink)" }}
            />
            {change.note || "It stopped and did not say why"}
          </p>
          {!change.coder && <Cost change={change} />}
        </>
      )}
      {status === "dropped" && change.note && (
        <Muted>Dropped because: {change.note}</Muted>
      )}
      <Actions change={change} detail={detail} inFull={inFull} />
    </>
  );
}

function PlanText({ change }: { change: Change }) {
  const { plan } = change;
  const rows = plan
    ? [
        ["Why", plan.why],
        ["What changes", plan.what],
        ["What must stay", plan.mustStay.join(" · ")],
        ["It worked if", plan.workedIf],
        ["Decided against", plan.others?.map(sentence).join(" ")],
      ]
    : [
        ["Problem", change.problem],
        ["Solution", change.solution],
        ["Proof", change.proof],
      ];
  // Somebody who just began to code wrote down nothing but a title.
  if (!rows.some(([, text]) => text)) return null;
  return (
    <dl className="space-y-2 text-xs leading-[18px]">
      {rows.map(
        ([name, text]) =>
          text && (
            <div key={name} className="flex flex-wrap gap-x-3">
              <dt
                className="w-28 shrink-0"
                style={{ color: "var(--b-pitch-600)" }}
              >
                {name}
              </dt>
              <dd
                className="flex-1 min-w-44 break-words"
                style={{ color: "var(--b-pitch)" }}
              >
                {text}
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}

function Actions({
  change,
  detail,
  inFull,
}: {
  change: Change;
  detail: ProductDetail;
  inFull: boolean;
}) {
  const { product } = detail;
  const { status, prUrl } = change;
  const may = product.mayDecide;
  const allPaused = useAllPaused();
  const paused = pausedBecause(change, product, allPaused);
  const nameOf = usePersonName();
  const { busy, error, run } = useAction();
  const [dropping, setDropping] = useState(false);
  const [choosing, setChoosing] = useState(false);

  // An idea can be put off. Work that was begun is dropped, which says it more plainly.
  const drop = !may
    ? null
    : status === "suggested" || status === "plan"
      ? "Not now"
      : status === "stuck"
        ? "Drop it"
        : null;
  if (dropping && drop)
    return (
      <DropForm
        change={change}
        label={drop}
        onCancel={() => setDropping(false)}
      />
    );

  const startsWork = may && (status === "plan" || status === "stuck");
  // Where no product manager is on, only people change the code, and the buttons that set
  // HQ's agent to work are left out: the server would refuse.
  const byManager = !lacksManager(product, change);
  const onGitHub = ["ready", "merged", "live", "dropped"].includes(status);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {status === "suggested" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => productApi.makePlan(change))}
            className="b-btn b-btn-secondary"
          >
            Make a plan
          </button>
        )}
        {status === "plan" && may && byManager && (
          <button
            type="button"
            disabled={busy || paused !== null}
            onClick={() => run(() => productApi.buildIt(change))}
            className="b-btn b-btn-bolster"
          >
            Build it
          </button>
        )}
        {status === "stuck" && may && byManager && (
          <button
            type="button"
            disabled={busy || paused !== null}
            onClick={() => run(() => productApi.goOn(change))}
            className="b-btn b-btn-bolster"
          >
            Go on
          </button>
        )}
        {(startsWork || status === "coding") && (
          <CodeButton
            change={change}
            product={product}
            className={`b-btn ${startsWork && !byManager ? "b-btn-bolster" : "b-btn-secondary"}`}
          />
        )}
        {["planning", "building", "coding"].includes(status) && may && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => productApi.stop(change))}
            className="b-btn b-btn-secondary"
          >
            Stop
          </button>
        )}
        {status === "ready" && !inFull && (
          <button
            type="button"
            onClick={() => openChange(change)}
            className="b-btn b-btn-bolster"
          >
            Review the change
          </button>
        )}
        {status === "stuck" && prUrl && !inFull && (
          <button
            type="button"
            onClick={() => openChange(change)}
            className="b-btn b-btn-secondary"
          >
            Review
          </button>
        )}
        {prUrl && (onGitHub || (status === "stuck" && inFull)) && (
          <GitHubButton url={prUrl} />
        )}
        {(status === "plan" || inFull) && (
          <MockupButton detail={detail} mockupId={change.mockupId} />
        )}
        {drop && (status === "suggested" || byManager) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setChoosing(true)}
            className="b-btn b-btn-ghost"
          >
            Options
          </button>
        )}
        {drop && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setDropping(true)}
            className="b-btn b-btn-ghost"
          >
            {drop}
          </button>
        )}
      </div>
      {startsWork && !byManager && (
        <Muted className="block">
          It has no product manager yet, so a person has to build it
        </Muted>
      )}
      {startsWork && byManager && paused && (
        <Muted className="block">{paused}</Muted>
      )}
      {status === "stuck" && may && byManager && !paused && (
        <Muted className="block">
          Go on lets it spend up to ${limitOf(product, change)} more
        </Muted>
      )}
      {status === "plan" && !may && (
        <Muted className="block">
          {product.responsibleId
            ? `${nameOf(product.responsibleId)} or an admin decides whether to build it`
            : "An admin decides whether to build it"}
        </Muted>
      )}
      <ErrorText>{error}</ErrorText>
      {choosing && (
        <HowDialog
          change={change}
          product={product}
          paused={paused}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  );
}
