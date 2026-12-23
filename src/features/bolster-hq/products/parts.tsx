import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { downloadBlob } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { errorMessage } from "../workflows/fields";
import type { Change } from "./types";

/* Pieces every page of a product uses, so that they look and act the same. */

const TONES = {
  plain: { background: "var(--b-cement-200)", color: "var(--b-pitch-600)" },
  info: {
    background: "var(--b-blueprint-50)",
    color: "var(--b-blueprint-600)",
  },
  warn: { background: "var(--b-orange-100)", color: "var(--b-orange-900)" },
  bad: { background: "var(--b-red-100)", color: "var(--b-danger-ink)" },
  // Yellow stays yellow in dark mode, so its text stays black.
  you: { background: "var(--b-yellow)", color: "var(--b-fixed-black)" },
} as const;
export type Tone = keyof typeof TONES;

export function Pill({
  tone = "plain",
  icon,
  children,
}: {
  tone?: Tone;
  icon?: FaIconName;
  children: ReactNode;
}) {
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0"
      style={TONES[tone]}
    >
      {icon && <FaIcon name={icon} className="w-3 h-3" />}
      {children}
    </span>
  );
}

/** How many things wait for a person. Nothing when none do. */
export function YouCount({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span
      className="text-[11px] leading-4 font-medium rounded-full px-1.5 shrink-0"
      style={TONES.you}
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
    <section className={cn("b-card p-5 space-y-3 min-w-0", className)}>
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
  stuck: { name: "Stopped", tone: "warn" },
  ready: { name: "Ready for you", tone: "you" },
  merged: { name: "Merged", tone: "plain" },
  live: { name: "With customers", tone: "plain" },
  dropped: { name: "Dropped", tone: "plain" },
};

export function ChangeStatusPill({ change }: { change: Change }) {
  const { name, tone } = CHANGE_STATUS[change.status];
  if (!change.deep) return <Pill tone={tone}>{name}</Pill>;
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <Pill>Deep</Pill>
      <Pill tone={tone}>{name}</Pill>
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
