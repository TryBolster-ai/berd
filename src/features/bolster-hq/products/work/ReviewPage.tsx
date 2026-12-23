import { type ReactNode, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText, INPUT_CLASS } from "../../workflows/fields";
import {
  ChangeStatusPill,
  Empty,
  moment,
  money,
  Muted,
  plural,
  Section,
  useAction,
  usePersonName,
} from "../parts";
import type { Change, ProductDetail } from "../types";
import { useBackFromGitHub } from "../useBackFromGitHub";
import { openProduct, productApi } from "../useProducts";
import { ChangedFiles } from "./ChangedFiles";
import {
  CHECKS,
  CheckText,
  DropForm,
  GitHubButton,
  MockupButton,
} from "./changeParts";
import { comesFrom, didItWork } from "./changes";
import { PlanBody } from "./PlanCard";

interface Props {
  detail: ProductDetail;
  change: Change;
}

/** One change in full. A finished one is laid out for deciding: what customers get and
    what was checked, with the decision beside it. Any other shows its plan and what can
    be done about it now, because there is nothing to merge yet, or any more. */
export function ReviewPage({ detail, change }: Props) {
  useBackFromGitHub(change);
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
          <Section title="The plan">
            <PlanBody detail={detail} change={change} inFull />
          </Section>
          {change.checks.length > 0 && <Checks change={change} />}
          {files}
          {(change.status === "merged" || change.status === "live") && (
            <Afterwards detail={detail} change={change} />
          )}
        </div>
      )}
    </div>
  );
}

function Head({ detail, change }: Props) {
  const nameOf = usePersonName();
  const { product } = detail;
  const repo = product.repos.find((r) => r.repo === change.repo);
  const facts = [
    comesFrom(change, detail, nameOf),
    ...(change.files.length
      ? [`${plural(change.files.length, "file")} changed`]
      : []),
    ...(change.status === "ready" && repo
      ? [
          repo.baseBranch === repo.liveBranch
            ? "customers get it once it is merged"
            : "customers get it in the next release",
        ]
      : []),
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
                  <Muted className="block mt-0.5">{check.detail}</Muted>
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

/** What the person does with a finished change. HQ cannot merge, on purpose: a person
    does it on GitHub, so their own name is on what customers get. */
function YourCall({ detail, change }: Props) {
  const [doing, setDoing] = useState<"asking" | "dropping" | null>(null);
  const problems = change.checks.filter((c) => c.state === "problem").length;
  const waiting = change.checks.some((c) => c.state === "waiting");
  return (
    <Section title="Your call">
      <p className="text-sm">
        You merge it on GitHub under your own name. The product manager cannot.
      </p>
      {problems > 0 && (
        <p className="text-sm" style={{ color: "var(--b-danger-ink)" }}>
          {plural(problems, "check")} found a problem. Read it before you merge.
        </p>
      )}
      {!problems && waiting && (
        <Muted className="block">Some checks are still going</Muted>
      )}
      {doing === "asking" ? (
        <AskForMore
          change={change}
          mayDecide={detail.product.mayDecide}
          onClose={() => setDoing(null)}
        />
      ) : doing === "dropping" ? (
        <DropForm
          change={change}
          label="Drop it"
          onCancel={() => setDoing(null)}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {change.prUrl && (
            <GitHubButton
              url={change.prUrl}
              className="b-btn b-btn-bolster w-full"
            >
              Merge on GitHub
            </GitHubButton>
          )}
          <button
            type="button"
            onClick={() => setDoing("asking")}
            className="b-btn b-btn-secondary w-full"
          >
            Ask for a change
          </button>
          {detail.product.mayDecide && (
            <button
              type="button"
              onClick={() => setDoing("dropping")}
              className="b-btn b-btn-ghost w-full"
            >
              Drop it
            </button>
          )}
        </div>
      )}
    </Section>
  );
}

/** Sends the change back with what is still wrong. The same pull request is changed, so
    what was already good about it is kept. That is building, which costs money, so from
    people who may not decide it goes to the chat as a message about this change. */
function AskForMore({
  change,
  mayDecide,
  onClose,
}: {
  change: Change;
  mayDecide: boolean;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const { busy, error, run } = useAction();
  const text = typed.trim();
  const send = () =>
    run(async () => {
      if (mayDecide) {
        await productApi.askForMore(change, text);
        onClose();
        return;
      }
      await productApi.say(change.productId, { text, changeId: change.id });
      openProduct(change.productId, { tab: "chat" });
    });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-2"
    >
      <textarea
        rows={4}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        aria-label="What should be different?"
        placeholder="What should be different?"
        className={INPUT_CLASS}
      />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || !text}
          className="b-btn b-btn-bolster"
        >
          Send
        </button>
        <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
          Cancel
        </button>
      </div>
    </form>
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
  const why = change.plan?.why || change.problem;
  return (
    <Section title="Why this">
      <p className="text-sm whitespace-pre-line break-words">
        {why || "Nobody wrote down why"}
      </p>
      {change.proof && <Muted className="block">{change.proof}</Muted>}
      <Muted className="block">
        {approvedBy
          ? `Approved by ${nameOf(approvedBy)}${approvedAt ? ` ${moment(approvedAt)}` : ""}`
          : "Its settings let it start on this by itself"}{" "}
        · cost {money(change.costUsd)}
      </Muted>
    </Section>
  );
}
