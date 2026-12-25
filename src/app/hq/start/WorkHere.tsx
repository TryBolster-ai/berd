import { useState } from "react";
import {
  ChangeStatusPill,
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
import { type LocalWork, useLocalWork } from "../localWork";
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
  if (!items.length) return null;
  return (
    <Section title="On this computer">
      <ul>
        {items.map((item) => (
          <HereRow key={item.changeId} item={item} />
        ))}
      </ul>
    </Section>
  );
}

function HereRow({
  item: { changeId, work, change, baseBranch },
}: {
  item: HereItem;
}) {
  const me = useBolsterHqStore((s) => s.currentUserId);
  const agent = useAgentState(work.sessionId);
  const preparing = usePreparing((s) => s[changeId]);
  const parcel = useParcels((s) => s[changeId]);
  const [leaving, setLeaving] = useState(false);
  const standing = change ? whereItStands(change, work, me) : null;
  const title = change?.title ?? work.branch;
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
      {change && <ChangeStatusPill change={change} />}
      <Button
        kind="quiet"
        icon="trash"
        aria-label={`Take “${title}” off this computer`}
        title="Take it off this computer"
        onClick={() => setLeaving(true)}
      />
      {leaving && (
        <CleanUpDialog
          {...{ changeId, work, standing, baseBranch }}
          onClose={() => setLeaving(false)}
        />
      )}
    </li>
  );
}
