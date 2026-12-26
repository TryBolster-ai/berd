import type { ReactNode } from "react";
import { FaIcon } from "../../components/FaIcon";
import {
  ChangeStatusPill,
  Empty,
  moment,
  money,
  Muted,
  Pill,
  plural,
  Section,
  usePersonName,
} from "../parts";
import type { Change, ProductDetail } from "../types";
import { useBackFromGitHub } from "../useBackFromGitHub";
import { openProduct } from "../useProducts";
import { ChangedFiles } from "./ChangedFiles";
import { CHECKS, CheckText } from "./changeParts";
import {
  codedBy,
  didItWork,
  passedChecks,
  repoOf,
  seriesOf,
  storyOf,
} from "./changes";
import { HqRelease } from "./HqRelease";
import { PlanBody } from "./PlanCard";
import { UxReviewCard } from "./UxReviewCard";
import { YourCall } from "./YourCall";

interface Props {
  detail: ProductDetail;
  change: Change;
}

/** One change in full. A finished one is laid out as a decision cockpit: summary chips,
    customer impact, verified must-keeps, automated checks, and changed files alongside
    the sticky Your call rail. */
export function ReviewPage({ detail, change }: Props) {
  useBackFromGitHub(change);
  const done = change.status === "merged" || change.status === "live";
  const files = change.files.length > 0 && (
    // Fetched lines belong to one finished version, so a new version starts folded.
    <ChangedFiles key={change.readyAt} change={change} />
  );
  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll">
      <Head detail={detail} change={change} />
      {change.status === "ready" ? (
        <div className="p-4 sm:px-7 sm:py-5 grid gap-4 items-start xl:grid-cols-[minmax(0,1fr)_316px]">
          {/* On mobile, What people get comes first, then Your call, then Checks & Files.
              On desktop, left column holds Impact/Must-keeps/Checks/Files and right rail is sticky. */}
          <div className="space-y-4 min-w-0 xl:col-start-1 xl:row-start-1">
            <WhatChanges detail={detail} change={change} />
            {change.plan?.uxReview && (
              <UxReviewCard review={change.plan.uxReview} />
            )}
          </div>

          <div className="space-y-4 min-w-0 xl:col-start-2 xl:row-start-1 xl:row-span-3 xl:sticky xl:top-5">
            <YourCall detail={detail} change={change} />
            <div className="hidden xl:block space-y-4">
              <Afterwards detail={detail} change={change} />
              <WhyThis change={change} />
            </div>
          </div>

          <div className="space-y-4 min-w-0 xl:col-start-1 xl:row-start-2">
            {change.plan && change.plan.mustStay.length > 0 && (
              <VerifiedMustKeeps change={change} />
            )}
            <Checks change={change} />
            {files}
            <div className="xl:hidden space-y-4">
              <Afterwards detail={detail} change={change} />
              <WhyThis change={change} />
            </div>
          </div>
        </div>
      ) : (
        <div className="p-4 sm:px-7 sm:py-5 space-y-4 max-w-4xl">
          {done && repoOf(change, detail.product)?.isHq && (
            <Section title="How people get it">
              <HqRelease change={change} />
            </Section>
          )}
          {/* A person who codes a change themselves needs no plan for it. */}
          <Section
            title={change.coder && !change.plan ? "How far it is" : "The plan"}
          >
            <PlanBody detail={detail} change={change} inFull />
          </Section>
          {change.plan?.uxReview && (
            <UxReviewCard review={change.plan.uxReview} />
          )}
          {change.checks.length > 0 && <Checks change={change} />}
          {files}
          {done && <Afterwards detail={detail} change={change} />}
        </div>
      )}
    </div>
  );
}

function Head({ detail, change }: Props) {
  const nameOf = usePersonName();
  const { product } = detail;
  const repo = repoOf(change, product);
  const added = change.files.reduce((sum, f) => sum + f.added, 0);
  const removed = change.files.reduce((sum, f) => sum + f.removed, 0);
  const passed = change.checks.filter((c) => c.state === "ok").length;
  const problems = change.checks.filter((c) => c.state === "problem").length;
  const allChecksOk = passedChecks(change);

  const facts = [
    ...storyOf(change, detail, nameOf),
    ...(repo ? [repo.repo] : []),
    ...(change.status === "ready" && repo
      ? [
          repo.isHq
            ? "People get it with the next version of HQ"
            : repo.baseBranch === repo.liveBranch
              ? "Customers get it once it is merged"
              : "Customers get it in the next release",
        ]
      : []),
    ...(change.mergedBy ? [`merged by ${nameOf(change.mergedBy)}`] : []),
    ...(["merged", "live", "dropped"].includes(change.status) && change.costUsd
      ? [`cost ${money(change.costUsd)}`]
      : []),
  ];

  return (
    <header
      className="px-4 sm:px-7 pt-3.5 pb-4"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <button
        type="button"
        onClick={() =>
          openProduct(product.id, { tab: "work", changeId: undefined })
        }
        className="inline-flex items-center gap-1.5 py-1 text-xs hover:underline"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="arrowLeft" className="w-3 h-3" />
        {product.name} · Build
      </button>
      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <h2 className="b-h text-lg sm:text-xl min-w-0 break-words">
          {change.title}
        </h2>
        <ChangeStatusPill change={change} />
      </div>
      <Muted className="block mt-1">{facts.join(" · ")}</Muted>

      {/* Summary chips strip */}
      <div className="flex flex-wrap gap-2 mt-3">
        {change.checks.length > 0 && (
          <SummaryChip
            tone={allChecksOk ? "info" : problems > 0 ? "bad" : "plain"}
          >
            {passed} of {change.checks.length} checks passed
          </SummaryChip>
        )}
        {change.plan && change.plan.mustStay.length > 0 && (
          <SummaryChip>
            {plural(change.plan.mustStay.length, "must-keep")}
            {allChecksOk ? " verified" : ""}
          </SummaryChip>
        )}
        {change.files.length > 0 && (
          <SummaryChip>
            {plural(change.files.length, "file")} · +{added} −{removed}
          </SummaryChip>
        )}
        {change.costUsd > 0 && (
          <SummaryChip>Cost {money(change.costUsd)}</SummaryChip>
        )}
      </div>
    </header>
  );
}

function SummaryChip({
  tone = "plain",
  children,
}: {
  tone?: "plain" | "info" | "bad";
  children: ReactNode;
}) {
  const style =
    tone === "info"
      ? {
          background: "var(--b-blueprint-50)",
          color: "var(--b-blueprint-600)",
        }
      : tone === "bad"
        ? {
            background: "var(--b-red-100)",
            color: "var(--b-danger-ink)",
          }
        : {
            background: "var(--b-cement-200)",
            color: "var(--b-pitch)",
          };
  return (
    <span
      className="inline-flex items-center h-6.5 px-2.5 rounded-(--b-radius-control) text-xs font-medium tabular-nums"
      style={style}
    >
      {children}
    </span>
  );
}

function WhatChanges({ detail, change }: Props) {
  const text = change.plan?.what || change.solution;
  const seriesId = seriesOf(detail, change.mockupId);
  const mockup = seriesId
    ? detail.mockups.find(
        (m) => m.id === change.mockupId || m.seriesId === seriesId,
      )
    : undefined;
  const screen = mockup
    ? detail.screens.find((s) => s.id === mockup.screenId)
    : undefined;

  return (
    <Section title="What people get">
      <p className="text-sm whitespace-pre-line break-words">
        {text || "The plan does not say. Read the files, or ask in the chat."}
      </p>
      {seriesId && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 rounded-(--b-radius)"
          style={{
            background: "var(--b-page)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <div className="min-w-0">
            <div
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Linked Design Canvas mock-up
            </div>
            <Muted className="block truncate">
              {[
                screen?.name,
                mockup?.title ? `${mockup.title} (v${mockup.version})` : null,
              ]
                .filter(Boolean)
                .join(" · ") || "Design Canvas"}
            </Muted>
          </div>
          <button
            type="button"
            onClick={() =>
              openProduct(detail.product.id, { tab: "design", seriesId })
            }
            className="b-btn b-btn-secondary shrink-0"
          >
            Open mock-up
          </button>
        </div>
      )}
    </Section>
  );
}

function VerifiedMustKeeps({ change }: { change: Change }) {
  const mustStay = change.plan?.mustStay ?? [];
  const verified = passedChecks(change);
  return (
    <Section
      title="Must-keeps verified"
      end={verified && <Pill tone="info">Checked by second agent</Pill>}
    >
      <ul className="divide-y divide-(--b-line-card)">
        {mustStay.map((keep) => (
          <li
            key={keep}
            className="flex items-start gap-2.5 py-3 first:pt-0 last:pb-0"
          >
            <span
              className="w-[18px] h-[18px] rounded-full grid place-items-center shrink-0 mt-0.5"
              style={{
                background: "var(--b-blueprint-50)",
                color: "var(--b-blueprint)",
              }}
            >
              <FaIcon name="check" className="w-2.5 h-2.5" />
            </span>
            <span
              className="text-sm font-medium min-w-0 break-words"
              style={{ color: "var(--b-pitch)" }}
            >
              {keep}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Checks({ change }: { change: Change }) {
  const passed = change.checks.filter((c) => c.state === "ok").length;
  const total = change.checks.length;
  const summary =
    total === 0
      ? undefined
      : passed === total
        ? `All ${total} passed`
        : `${passed} of ${total} passed`;

  return (
    <Section title="Automated checks" end={summary && <Muted>{summary}</Muted>}>
      {change.checks.length ? (
        <ul className="divide-y divide-(--b-line-card)">
          {change.checks.map((check) => {
            const badgeStyle =
              check.state === "ok"
                ? {
                    background: "var(--b-blueprint-50)",
                    color: "var(--b-blueprint)",
                  }
                : check.state === "problem"
                  ? {
                      background: "var(--b-red-100)",
                      color: "var(--b-danger-ink)",
                    }
                  : {
                      background: "var(--b-cement-200)",
                      color: "var(--b-pitch-600)",
                    };
            return (
              <li
                key={check.id}
                className="flex items-start gap-2.5 py-3 first:pt-0 last:pb-0"
              >
                <span
                  className="w-[18px] h-[18px] rounded-full grid place-items-center shrink-0 mt-0.5"
                  style={badgeStyle}
                >
                  <FaIcon
                    name={CHECKS[check.state].icon}
                    className="w-2.5 h-2.5"
                  />
                </span>
                <div className="min-w-0 break-words">
                  <div
                    className="text-sm font-medium"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    <CheckText check={check} />
                  </div>
                  {check.detail && (
                    // Some name one file on each line.
                    <Muted className="block mt-0.5 whitespace-pre-line">
                      {check.detail}
                    </Muted>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>Nothing was checked. Read the files before you merge it.</Empty>
      )}
    </Section>
  );
}

/** How anyone will know whether it helped. Without a count there is no answer to wait
    for, and it says that instead of promising one. */
function Afterwards({ detail, change }: Props) {
  const result = didItWork(change, detail.releases);
  const lines: [string, ReactNode][] = [
    ...(result ? [["Did it work?", result] as [string, string]] : []),
    ...(change.plan?.workedIf
      ? [["It worked if", change.plan.workedIf] as [string, string]]
      : []),
  ];
  return (
    <Section title="Afterwards">
      <p className="text-xs leading-5" style={{ color: "var(--b-body)" }}>
        {detail.product.usage.length
          ? "Compares usage for 4 weeks from the day customers get it."
          : "Nothing counts how this product is used yet, so it cannot tell whether this helped."}
      </p>
      {lines.map(([name, text]) => (
        <div key={name} className="space-y-0.5 break-words">
          <Muted className="block">{name}</Muted>
          <p className="text-xs leading-5" style={{ color: "var(--b-pitch)" }}>
            {text}
          </p>
        </div>
      ))}
    </Section>
  );
}

function WhyThis({ change }: { change: Change }) {
  const nameOf = usePersonName();
  const { approvedBy, approvedAt } = change;
  const coded = codedBy(change, nameOf);
  const why = change.plan?.why || change.problem;
  return (
    <Section title="Why this">
      <p
        className="text-xs leading-5 whitespace-pre-line break-words"
        style={{ color: "var(--b-body)" }}
      >
        {why || "Nobody wrote down why"}
      </p>
      {change.proof && <Muted className="block">{change.proof}</Muted>}
      <Muted className="block">
        {[
          coded ??
            (approvedBy
              ? `Approved by ${nameOf(approvedBy)}${approvedAt ? ` ${moment(approvedAt)}` : ""}`
              : "Its settings let it start on this by itself"),
          ...(coded && !change.costUsd
            ? []
            : [`Cost ${money(change.costUsd)}`]),
        ].join(" · ")}
      </Muted>
    </Section>
  );
}
