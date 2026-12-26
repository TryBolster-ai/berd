import { useState } from "react";
import {
  ChangeStatusPill,
  DeployBranchPill,
  Muted,
  Section,
} from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import type {
  Change,
  ProductDetail,
} from "@/features/bolster-hq/products/types";
import { openProduct } from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { useAgentState } from "../agents/agentState";
import {
  archiveWork,
  isSessionArchived,
  type LocalWork,
  unarchiveWork,
  useLocalWork,
} from "../localWork";
import { useParcels } from "../sendWork";
import { usePreparing } from "../startWork";
import { whereItStands } from "../work/whereItStands";
import { CleanUpDialog } from "../work/CleanUpDialog";
import { statusWords } from "../work/words";

export interface HereItem {
  changeId: string;
  work: LocalWork;
  /** Missing when HQ does not show it any more. Its folder is here all the same. */
  change?: Change;
  /** What its folder is compared with, to say what would be lost with it. */
  baseBranch?: string;
}

/** What is on this computer for a product, the newest first. Also what is long merged or
    gone from HQ, because its folder takes up room until somebody takes it away. */
export function useWorkHere({ product, changes }: ProductDetail): HereItem[] {
  const work = useLocalWork((s) => s.work);
  return Object.entries(work)
    .filter(([, { productId }]) => productId === product.id)
    .map(([changeId, one]) => ({
      changeId,
      work: one,
      change: changes.find(({ id }) => id === changeId),
      baseBranch: product.repos.find(({ repo }) => repo === one.repo)
        ?.baseBranch,
    }))
    .sort((a, b) =>
      (b.change?.createdAt ?? "").localeCompare(a.change?.createdAt ?? ""),
    );
}

export function WorkHere({ items }: { items: HereItem[] }) {
  const [showArchived, setShowArchived] = useState(false);
  if (!items.length) return null;
  const active = items.filter(
    (item) => !isSessionArchived(item.work, item.change),
  );
  const archived = items.filter((item) =>
    isSessionArchived(item.work, item.change),
  );
  return (
    <Section
      title="On this computer"
      help="Sessions stay here until you archive them, or 10 days after they are merged"
    >
      {active.length > 0 && (
        <ul>
          {active.map((item) => (
            <HereRow key={item.changeId} item={item} archived={false} />
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <div
          className={
            active.length > 0 ? "pt-2 border-t border-(--b-line-card)" : ""
          }
        >
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="text-xs font-medium hover:underline"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {showArchived
              ? `Hide archived (${archived.length})`
              : `Archived (${archived.length})`}
          </button>
          {showArchived && (
            <ul className="mt-2">
              {archived.map((item) => (
                <HereRow key={item.changeId} item={item} archived />
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}

function HereRow({
  item: { changeId, work, change, baseBranch },
  archived,
}: {
  item: HereItem;
  archived: boolean;
}) {
  const me = useBolsterHqStore((s) => s.currentUserId);
  const agent = useAgentState(work.sessionId);
  const preparing = usePreparing((s) => s[changeId]);
  const parcel = useParcels((s) => s[changeId]);
  const [leaving, setLeaving] = useState(false);
  const standing = change ? whereItStands(change, work, me) : null;
  const title = change?.title ?? work.branch;
  const deployedBranch = change?.plan?.deployedBranch ?? work.deployedBranch;
  const deployedTarget = change?.plan?.deployedTarget ?? work.deployedTarget;
  const deployedUrl = change?.plan?.deployedUrl ?? work.deployedUrl;
  const open = () =>
    openProduct(work.productId, { tab: "code", codingId: changeId });
  return (
    <li
      aria-label={title}
      className="py-3 last:pb-0 border-t border-(--b-line-card) flex items-center gap-3"
    >
      <div className="flex-1 min-w-0">
        <button
          type="button"
          onClick={open}
          className="text-left text-sm font-medium break-words hover:underline"
          style={{ color: "var(--b-pitch)" }}
        >
          {title}
        </button>
        <Muted className="block mt-0.5">
          {statusWords({ work, preparing, parcel, agent, standing })}
        </Muted>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <DeployBranchPill
          branch={deployedBranch}
          target={deployedTarget}
          status={change?.status}
          url={deployedUrl}
        />
        {change && <ChangeStatusPill change={change} />}
        <Button
          kind="quiet"
          icon={archived ? "undo" : "archive"}
          aria-label={archived ? `Unarchive “${title}”` : `Archive “${title}”`}
          title={archived ? "Unarchive session" : "Archive session"}
          onClick={() =>
            archived ? unarchiveWork(changeId) : archiveWork(changeId)
          }
        />
        <Button
          kind="quiet"
          icon="trash"
          aria-label={`Take “${title}” off this computer`}
          title="Take it off this computer"
          onClick={() => setLeaving(true)}
        />
      </div>
      {leaving && (
        <CleanUpDialog
          {...{ changeId, work, standing, baseBranch }}
          onClose={() => setLeaving(false)}
        />
      )}
    </li>
  );
}
