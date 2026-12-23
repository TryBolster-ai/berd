import { type ReactNode, useState } from "react";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { openExternalUrl } from "../../platform/bridge";
import { ErrorText, INPUT_CLASS } from "../../workflows/fields";
import { moment, Muted, money, useAction, usePersonName } from "../parts";
import type { Change, ChangeCheck, ChangeStep, ProductDetail } from "../types";
import { openProduct, productApi } from "../useProducts";
import { seriesOf } from "./changes";

/* Pieces of a change that its card in the chat, its card under Work and its own page
   all show. */

export const CHECKS: Record<
  ChangeCheck["state"],
  { icon: FaIconName; colour: string; word: string }
> = {
  ok: { icon: "check", colour: "var(--b-pitch)", word: "Passed" },
  problem: {
    icon: "warning",
    colour: "var(--b-danger-ink)",
    word: "Problem",
  },
  waiting: { icon: "clock", colour: "var(--b-pitch-600)", word: "Still going" },
  unknown: { icon: "minus", colour: "var(--b-pitch-600)", word: "Not checked" },
};

/** What a check found. The icon says how it went, and people who cannot see it hear the
    word. "Not checked" is always written out, or it would read as passed. */
export function CheckText({ check }: { check: ChangeCheck }) {
  return (
    <span
      style={{
        color: check.state === "problem" ? "var(--b-danger-ink)" : undefined,
      }}
    >
      <span className={check.state === "unknown" ? undefined : "sr-only"}>
        {CHECKS[check.state].word}:{" "}
      </span>
      {check.text}
    </span>
  );
}

function Line({
  icon,
  colour,
  children,
}: {
  icon: FaIconName;
  colour: string;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-2 text-xs leading-5">
      <FaIcon
        name={icon}
        className="w-3.5 h-3.5 mt-[3px] shrink-0"
        style={{ color: colour }}
      />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

export function CheckLines({ checks }: { checks: ChangeCheck[] }) {
  if (!checks.length) return <Muted>Nothing has been checked yet</Muted>;
  return (
    <ul className="space-y-1">
      {checks.map((check) => (
        <Line key={check.id} {...CHECKS[check.state]}>
          <CheckText check={check} />
        </Line>
      ))}
    </ul>
  );
}

const STEPS: Record<ChangeStep["state"], { icon: FaIconName; colour: string }> =
  {
    done: { icon: "check", colour: "var(--b-pitch)" },
    now: { icon: "clock", colour: "var(--b-pitch-600)" },
    problem: { icon: "warning", colour: "var(--b-danger-ink)" },
  };

export function Steps({ steps }: { steps: ChangeStep[] }) {
  if (!steps.length) return <Muted>It has just started</Muted>;
  return (
    <ul className="space-y-1" aria-label="Steps">
      {steps.map((step, i) => (
        // Steps are only ever added at the end, so their place names them.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <Line key={i} {...STEPS[step.state]}>
          {step.text}
        </Line>
      ))}
    </ul>
  );
}

/** What it cost so far and where it stops, which is further on each time a person presses
    a button that sets it to work. */
export function Cost({ change }: { change: Change }) {
  return (
    <Muted>
      {money(change.costUsd)}, stops at {money(change.limitUsd)}
    </Muted>
  );
}

/** Who pressed Build it and when. Empty while nobody has. It wraps, because a long name
    does not fit beside a title on a phone. */
export function PressedBy({ change }: { change: Change }) {
  const nameOf = usePersonName();
  if (!change.approvedBy) return null;
  return (
    <span
      className="inline-flex items-start gap-1.5 px-2 py-0.5 rounded-(--b-radius-card) text-xs font-medium"
      style={{ background: "var(--b-cement-200)", color: "var(--b-pitch-600)" }}
    >
      <FaIcon name="check" className="w-3 h-3 mt-0.5 shrink-0" />
      <span>
        Build it pressed by {nameOf(change.approvedBy)}
        {change.approvedAt && `, ${moment(change.approvedAt)}`}
      </span>
    </span>
  );
}

/** Opens the mock-up on the canvas. Not shown once the mock-up itself is gone. */
export function MockupButton({
  detail,
  mockupId,
  className = "b-btn b-btn-secondary",
}: {
  detail: ProductDetail;
  mockupId: string | null;
  className?: string;
}) {
  const seriesId = seriesOf(detail, mockupId);
  if (!seriesId) return null;
  return (
    <button
      type="button"
      onClick={() =>
        openProduct(detail.product.id, { tab: "design", seriesId })
      }
      className={className}
    >
      See the mock-up
    </button>
  );
}

/** Opens a pull request in the browser. HQ never merges one itself. */
export function GitHubButton({
  url,
  className = "b-btn b-btn-secondary",
  children = "Open in GitHub",
}: {
  url: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => void openExternalUrl(url)}
      className={className}
    >
      <FaIcon name="external" className="w-3 h-3" />
      {children}
    </button>
  );
}

const focus = (input: HTMLInputElement | null) => input?.focus();

/** Asks why before a change is put away, in one line that may stay empty. The reason is
    kept in the history, where it answers the next person who has the same idea. */
export function DropForm({
  change,
  label,
  onCancel,
}: {
  change: Change;
  label: "Not now" | "Drop it";
  onCancel: () => void;
}) {
  const [why, setWhy] = useState("");
  const { busy, error, run } = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => productApi.drop(change, why.trim()));
      }}
      className="space-y-2 w-full"
    >
      <input
        ref={focus}
        value={why}
        onChange={(e) => setWhy(e.target.value)}
        maxLength={300}
        aria-label="Why (optional)"
        placeholder="Why? You can leave this empty"
        className={INPUT_CLASS}
      />
      {change.prUrl && (
        <Muted className="block">This closes its pull request on GitHub</Muted>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="b-btn b-btn-secondary">
          {label}
        </button>
        <button type="button" onClick={onCancel} className="b-btn b-btn-ghost">
          Cancel
        </button>
      </div>
    </form>
  );
}
