import type { ReactNode } from "react";
import { FaIcon } from "../../components/FaIcon";
import {
  ChangeStatusPill,
  Empty,
  moment,
  money,
  Muted,
  plural,
  Section,
  usePersonName,
} from "../parts";
import type { Change, ProductDetail } from "../types";
import { useBackFromGitHub } from "../useBackFromGitHub";
import { openProduct } from "../useProducts";
import { ChangedFiles } from "./ChangedFiles";
import { CHECKS, CheckText, MockupButton } from "./changeParts";
import { codedBy, didItWork, repoOf, storyOf } from "./changes";
import { HqRelease } from "./HqRelease";
import { PlanBody } from "./PlanCard";
import { UxReviewCard } from "./UxReviewCard";
import { YourCall } from "./YourCall";

interface Props {
  detail: ProductDetail;
  change: Change;
}

/** One change in full. A finished one is laid out for deciding: what customers get and
    what was checked, with the decision beside it. Any other shows its plan and what can
    be done about it now, because there is nothing to merge yet, or any more. */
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
        // In one column the files come last, because most people decide without them.
        <div className="p-5 grid gap-4 items-start xl:grid-cols-[minmax(0,1fr)_20.5rem] xl:grid-rows-[auto_1fr]">
          <div className="space-y-4 min-w-0">
            <WhatChanges detail={detail} change={change} />
            {change.plan?.uxReview && (
              <UxReviewCard review={change.plan.uxReview} />
            )}
            <Checks change={change} />
          </div>
          <div className="space-y-4 min-w-0 xl:col-start-2 xl:row-start-1 xl:row-span-2">
            <YourCall detail={detail} change={change} />
            <Afterwards detail={detail} change={change} />
            <WhyThis change={change} />
          </div>
          {files}
        </div>
      ) : (
        <div className="p-5 space-y-4 max-w-4xl">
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
  const facts = [
    ...storyOf(change, detail, nameOf),
    ...(change.files.length
      ? [`${plural(change.files.length, "file")} changed`]
      : []),
    ...(change.status === "ready" && repo
      ? [
          repo.isHq
            ? "people get it with the next version of HQ"
            : repo.baseBranch === repo.liveBranch
              ? "customers get it once it is merged"
              : "customers get it in the next release",
        ]
      : []),
    // Whoever merged it on GitHub is only known there.
    ...(change.mergedBy ? [`merged by ${nameOf(change.mergedBy)}`] : []),
    // Before that, the cost stands further down, beside what it is spent on.
    ...(["merged", "live", "dropped"].includes(change.status) && change.costUsd
      ? [`cost ${money(change.costUsd)}`]
      : []),
  ];
  return (
    <div
      className="px-5 pt-3 pb-4"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <button
        type="button"
        onClick={() => openProduct(product.id, { tab: "work" })}
        className="flex items-center gap-2 py-1 text-xs hover:underline"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="arrowLeft" className="w-3 h-3" />
        {product.name}, Work
      </button>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="b-h text-xl min-w-0 break-words">{change.title}</h2>
        <ChangeStatusPill change={change} />
      </div>
      <Muted className="block mt-1">{facts.join(" · ")}</Muted>
    </div>
  );
}

function WhatChanges({ detail, change }: Props) {
  const text = change.plan?.what || change.solution;
  return (
    <Section title="What changes for customers">
      <p className="text-sm whitespace-pre-line break-words">
        {text || "The plan does not say. Read the files, or ask in the chat."}
      </p>
      {change.plan && change.plan.mustStay.length > 0 && (
        <div className="text-sm">
          <Muted>What must stay</Muted>
          <ul className="list-disc pl-5">
            {change.plan.mustStay.map((keep) => (
              <li key={keep}>{keep}</li>
            ))}
          </ul>
        </div>
      )}
      <MockupButton detail={detail} mockupId={change.mockupId} />
    </Section>
  );
}

function Checks({ change }: { change: Change }) {
  return (
    <Section title="Checks">
      {change.checks.length ? (
        <ul>
          {change.checks.map((check) => (
            <li
              key={check.id}
              className="flex items-start gap-3 py-3 border-t border-(--b-line-card)"
            >
              <FaIcon
                name={CHECKS[check.state].icon}
                className="w-3.5 h-3.5 mt-1 shrink-0"
                style={{ color: CHECKS[check.state].colour }}
              />
              <div className="min-w-0 break-words">
                <div className="text-sm font-medium">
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
          ))}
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
      <p className="text-sm">
        {detail.product.usage.length
          ? "It compares the numbers for 4 weeks from the day customers get it."
          : "Nothing counts how this product is used yet, so it cannot tell whether this helped."}
      </p>
      {lines.map(([name, text]) => (
        <div key={name} className="text-sm break-words">
          <Muted>{name}</Muted>
          <p>{text}</p>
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
      <p className="text-sm whitespace-pre-line break-words">
        {why || "Nobody wrote down why"}
      </p>
      {change.proof && <Muted className="block">{change.proof}</Muted>}
      <Muted className="block">
        {[
          coded ??
            (approvedBy
              ? `Approved by ${nameOf(approvedBy)}${approvedAt ? ` ${moment(approvedAt)}` : ""}`
              : "Its settings let it start on this by itself"),
          // Somebody's own agent costs HQ nothing, unless HQ's had begun on it.
          ...(coded && !change.costUsd
            ? []
            : [`cost ${money(change.costUsd)}`]),
        ].join(" · ")}
      </Muted>
    </Section>
  );
}
