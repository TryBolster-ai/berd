import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import type { DbRun, DbRunStatus, DbStatement } from "../types";
import { aboutRun } from "./words";

type State = DbRunStatus | DbStatement["status"];

const LOOKS: Record<State, { icon: FaIconName; color: string; says: string }> =
  {
    waiting: { icon: "clock", color: "var(--b-pitch-400)", says: "Waiting" },
    running: { icon: "refresh", color: "var(--b-focus)", says: "Running" },
    done: { icon: "check", color: "var(--b-success-ink)", says: "Done" },
    failed: { icon: "x", color: "var(--b-danger-ink)", says: "Failed" },
    stopped: { icon: "stop", color: "var(--b-orange-900)", says: "Stopped" },
    lost: { icon: "warning", color: "var(--b-orange-900)", says: "Not known" },
  };

/** Whether something runs, is done or failed. */
export function RunIcon({
  state,
  className,
}: {
  state: State;
  className?: string;
}) {
  const { icon, color, says } = LOOKS[state];
  return (
    <span role="img" aria-label={says} title={says} className="shrink-0">
      <FaIcon
        name={icon}
        spin={state === "running"}
        className={cn("w-3.5 h-3.5", className)}
        style={{ color }}
      />
    </span>
  );
}

/** One line about a run, with the seconds going on while it does. */
export function RunLine({ run }: { run: DbRun }) {
  const [now, setNow] = useState(Date.now);
  const goes = run.status === "running";
  useEffect(() => {
    if (!goes) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [goes]);
  return <span className="tabular-nums">{aboutRun(run, now)}</span>;
}
