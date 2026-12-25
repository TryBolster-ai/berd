import { agentName } from "@/features/bolster-hq/products/code/agents";
import {
  ChangeStatusPill,
  Empty,
  Section,
  usePersonName,
} from "@/features/bolster-hq/products/parts";
import type {
  Change,
  ProductDetail,
} from "@/features/bolster-hq/products/types";
import { CodingNow } from "@/features/bolster-hq/products/work/changeParts";
import {
  openChange,
  whyNotCoded,
} from "@/features/bolster-hq/products/work/changes";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { StartForm } from "./StartForm";
import { BackToStart } from "./BackToStart";

/** A change that is not on this computer: a plan, one that the product manager built, or
    one that somebody is coding. It says what taking it here means before anything happens,
    because whoever has it loses it by that. */
export function PickUpPage({
  detail: { product },
  change,
}: {
  detail: ProductDetail;
  change: Change;
}) {
  const nameOf = usePersonName();
  const me = useBolsterHqStore((s) => s.currentUserId);
  const { coder, status, title } = change;
  const no = whyNotCoded(change);
  const isNew = status === "plan" || status === "suggested";
  const theirs = status === "coding" && coder && coder.personId !== me;
  const elsewhere = status === "coding" && coder?.personId === me;

  return (
    <div className="h-full overflow-y-auto b-scroll">
      <div className="mx-auto max-w-2xl px-5 py-8 space-y-5">
        <BackToStart productId={product.id} />
        <div className="flex items-start gap-3">
          <h2 className="b-h text-2xl flex-1 min-w-0 break-words">{title}</h2>
          <ChangeStatusPill change={change} />
        </div>
        {(theirs || elsewhere) && (
          <Section
            title={
              theirs
                ? `${nameOf(coder.personId)} is coding this with ${agentName(coder.harness)}`
                : "You are coding this on another computer"
            }
          >
            <CodingNow change={change} />
            <p className="text-sm">
              When you take it over, {theirs ? "they" : "that computer"} can no
              longer send it. You go on from what was sent to GitHub. Everything
              else stays on that computer.
            </p>
          </Section>
        )}
        {no ? (
          <Empty
            action={
              <button
                type="button"
                onClick={() => openChange(change)}
                className="b-btn b-btn-secondary"
              >
                Open the change
              </button>
            }
          >
            {no}
          </Empty>
        ) : (
          <StartForm
            product={product}
            change={change}
            placeholder={
              isNew
                ? "The agent gets the plan. Add what it should know beside that"
                : "What should happen next? You can leave this empty"
            }
            usually={isNew ? `Build “${title}”` : `Go on with “${title}”`}
            label={theirs || elsewhere ? "Take it over" : "Start"}
          />
        )}
      </div>
    </div>
  );
}
