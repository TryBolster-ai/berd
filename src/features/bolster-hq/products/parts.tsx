import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { Pill, type Tone, TONES } from "../components/Pill";
import { downloadBlob } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { errorMessage } from "../workflows/fields";
import type { Change, DeployTargetKind } from "./types";

export { Pill, type Tone };

/* Pieces every page of a product uses, so that they look and act the same. */

/** A compact numeric or status count badge. */
export function CountBadge({
  count,
  tone = "plain",
  label,
}: {
  count: number;
  tone?: "plain" | "info" | "warn" | "bad";
  label?: string;
}) {
  if (!count) return null;
  return (
    <span
      className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-xs font-medium tabular-nums shrink-0"
      style={TONES[tone]}
      title={label}
    >
      {count}
    </span>
  );
}

/** How many things wait for a person. Nothing when none do. */
export function YouCount({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span
      className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-xs font-medium tabular-nums shrink-0"
      style={TONES.info}
      title={`${count} ${count === 1 ? "thing needs" : "things need"} you`}
    >
      {count}
    </span>
  );
}

export function Muted({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn("text-xs", className)}
      style={{ color: "var(--b-pitch-600)" }}
    >
      {children}
    </span>
  );
}

/** A card with a title, a line about it and something on the right. */
export function Section({
  title,
  help,
  end,
  children,
  className,
}: {
  title: ReactNode;
  help?: ReactNode;
  end?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-(--b-radius-card) p-5 space-y-3 min-w-0",
        className,
      )}
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="b-h text-base flex items-center gap-2">{title}</h2>
        {help && <Muted className="flex-1 min-w-40">{help}</Muted>}
        {end && <div className="ml-auto flex items-center gap-2">{end}</div>}
      </div>
      {children}
    </section>
  );
}

/** Nothing here yet, said plainly, and what to do about it. */
export function Empty({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className="rounded-(--b-radius) px-4 py-6 text-center text-sm space-y-3"
      style={{
        border: "1px dashed var(--b-line-card)",
        color: "var(--b-pitch-600)",
      }}
    >
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Buttons that pick one of a few pages. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { id: T; name: string }[];
  /** null when none of them is open. */
  value: T | null;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <nav
      aria-label={label}
      className="flex gap-1 overflow-x-auto b-no-scrollbar"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          aria-current={t.id === value ? "page" : undefined}
          className="px-2.5 py-1 rounded-(--b-radius) text-xs font-medium whitespace-nowrap"
          style={
            t.id === value
              ? { background: "var(--b-cement-200)", color: "var(--b-pitch)" }
              : { color: "var(--b-pitch-600)" }
          }
        >
          {t.name}
        </button>
      ))}
    </nav>
  );
}

/** Runs what a button does, keeps the button from being pressed twice and shows what
    went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function usePersonName() {
  const people = useBolsterHqStore((s) => s.people);
  return (id: string | null | undefined) =>
    people.find((p) => p.id === id)?.name ??
    (id ? "Someone who left" : "Nobody");
}

/** A stored picture, fetched with the session because the server refuses others. */
export function Picture({
  id,
  alt,
  className,
}: {
  id: string;
  alt: string;
  className?: string;
}) {
  const url = usePictureUrl(id);
  if (url === null)
    return (
      <span
        className="block p-3 text-xs"
        style={{ color: "var(--b-pitch-600)" }}
      >
        This picture is no longer there
      </span>
    );
  return url ? <img src={url} alt={alt} className={className} /> : null;
}

/** An address for a stored picture: "" while it loads, null when it is gone. */
export function usePictureUrl(id: string | null): string | null {
  const server = useBolsterHqStore((s) => s.controlPlaneUrl);
  const [url, setUrl] = useState<string | null>("");
  useEffect(() => {
    if (!id) return;
    let made = "";
    let gone = false;
    setUrl("");
    downloadBlob(id, server)
      .then((blob) => {
        if (gone) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => !gone && setUrl(null));
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, server]);
  return id ? url : null;
}

export const CHANGE_STATUS: Record<
  Change["status"],
  { name: string; tone: Tone }
> = {
  suggested: { name: "Suggestion", tone: "plain" },
  planning: { name: "Planning", tone: "info" },
  plan: { name: "Plan", tone: "info" },
  queued: { name: "Next", tone: "plain" },
  building: { name: "Building", tone: "info" },
  coding: { name: "Being coded", tone: "info" },
  stuck: { name: "Stopped", tone: "warn" },
  ready: { name: "Ready for you", tone: "you" },
  merged: { name: "Merged", tone: "plain" },
  live: { name: "With customers", tone: "plain" },
  dropped: { name: "Dropped", tone: "plain" },
};

/** What a tab from before a release says of a status that only came with it. It used to
    take the whole page down. */
const NEWER: { name: string; tone: Tone } = {
  name: "In progress",
  tone: "info",
};

export function ChangeStatusPill({ change }: { change: Change }) {
  const { name, tone } = CHANGE_STATUS[change.status] ?? NEWER;
  if (!change.deep) return <Pill tone={tone}>{name}</Pill>;
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <Pill>Deep</Pill>
      <Pill tone={tone}>{name}</Pill>
    </span>
  );
}

const DEPLOY_TARGET_META: Record<
  DeployTargetKind,
  { label: string; tone: Tone }
> = {
  live: { label: "Live", tone: "you" },
  staging: { label: "Staging", tone: "info" },
  next: { label: "Next", tone: "warn" },
  release: { label: "Release", tone: "info" },
};

/** Shows which deployment branch a change is deployed to (Live, Staging, Next, or an
    isolated release-1xxx branch). Renders nothing when not yet deployed. */
export function DeployBranchPill({
  branch,
  target,
  status,
  url,
}: {
  branch?: string | null;
  target?: DeployTargetKind | null;
  status?: Change["status"];
  url?: string | null;
}) {
  const inferredTarget: DeployTargetKind | null =
    target ??
    (status === "live" ? "live" : status === "merged" ? "staging" : null);
  if (!branch && !inferredTarget) return null;
  const meta = inferredTarget ? DEPLOY_TARGET_META[inferredTarget] : null;
  const label =
    meta && branch
      ? branch.toLowerCase() === meta.label.toLowerCase()
        ? meta.label
        : `${meta.label} · ${branch}`
      : (branch ?? meta?.label ?? "");
  if (!label) return null;
  return (
    <span
      title={url ? `Deployed to ${label} (${url})` : `Deployed to ${label}`}
      className="inline-flex shrink-0"
    >
      <Pill tone={meta?.tone ?? "plain"} icon="branch">
        {label}
      </Pill>
    </span>
  );
}

export const money = (usd: number) =>
  `$${usd < 10 ? usd.toFixed(2) : Math.round(usd)}`;

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** "20 Dec", with the year when it is another one. */
export function day(iso: string) {
  // A bare date is that day everywhere, not midnight in London.
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === new Date().getFullYear()
      ? {}
      : { year: "numeric" }),
  });
}

export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** "today at 6:00 am", "tomorrow at 6:00 am" or "28 Dec at 6:00 am". */
export function moment(iso: string) {
  const days = Math.round(
    (new Date(iso).setHours(12, 0, 0, 0) - new Date().setHours(12, 0, 0, 0)) /
      86_400_000,
  );
  const name =
    days === 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : days === -1
          ? "yesterday"
          : day(iso);
  return `${name} at ${clock(iso)}`;
}
