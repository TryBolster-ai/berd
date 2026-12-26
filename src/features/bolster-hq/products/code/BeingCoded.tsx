import type { ReactNode } from "react";
import {
  ChangeStatusPill,
  DeployBranchPill,
  Muted,
  Section,
  usePersonName,
} from "../parts";
import type { Change } from "../types";
import { CheckLines, CodingNow, GitHubButton } from "../work/changeParts";
import { codedBy, openChange } from "../work/changes";

/** What people code on a product themselves, and how far each is: at it, waiting for the
    tests, ready to merge or on its way to everybody. It is the same for everyone in HQ,
    from what the server knows, so it needs neither the desktop app nor a right. The words
    and files on somebody's computer are not in it, because nobody but them sees those.
    Nothing shows while there is nothing. Pick the changes with `codedByPeople`. */
export function BeingCoded({
  changes,
  title = "Being coded",
  help = "People change the code themselves here, each on their own computer",
  actions,
}: {
  changes: Change[];
  title?: string;
  help?: string;
  /** Buttons for one of them, for a place where more can be done than look at it. */
  actions?: (change: Change) => ReactNode;
}) {
  const nameOf = usePersonName();
  if (!changes.length) return null;
  return (
    <Section title={title} help={help}>
      <ul>
        {changes.map((change) => (
          <li
            key={change.id}
            aria-label={change.title}
            className="py-3 last:pb-0 border-t border-(--b-line-card) space-y-2"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => openChange(change)}
                  className="text-left text-sm font-medium break-words hover:underline"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {change.title}
                </button>
                <Muted className="block mt-0.5">
                  {codedBy(change, nameOf)}
                </Muted>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <DeployBranchPill
                  branch={change.plan?.deployedBranch}
                  target={change.plan?.deployedTarget}
                  status={change.status}
                  url={change.plan?.deployedUrl}
                />
                <ChangeStatusPill change={change} />
              </div>
            </div>
            <HowFar change={change} />
            <div className="flex flex-wrap gap-2 empty:hidden">
              {actions?.(change)}
              {change.prUrl && <GitHubButton url={change.prUrl} />}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Once it was sent, what was checked says more than what somebody did last. */
function HowFar({ change }: { change: Change }) {
  if (change.status === "coding") return <CodingNow change={change} />;
  if (change.status === "stuck")
    return <Muted className="block">{change.note || "It stopped"}</Muted>;
  return <CheckLines checks={change.checks} />;
}
