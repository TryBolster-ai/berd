import { ChangeStatusPill, Pill } from "../parts";
import type { Bug, Change } from "../types";

/** Where a bug is: how far its fix has come, or that there is none yet. */
export function BugStatus({ bug, changes }: { bug: Bug; changes: Change[] }) {
  const change = changes.find((c) => c.id === bug.changeId);
  if (bug.status !== "open")
    return <Pill>{bug.status === "fixed" ? "Fixed" : "Not a bug"}</Pill>;
  if (change && change.status !== "dropped")
    return <ChangeStatusPill change={change} />;
  return <Pill>Not planned yet</Pill>;
}
