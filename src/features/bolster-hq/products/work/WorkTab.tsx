import { type ReactNode, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import {
  ChangeStatusPill,
  Empty,
  Muted,
  Pill,
  useAction,
  usePersonName,
} from "../parts";
import { CodeButton } from "../code/CodeButton";
import type { Change, ChangeStatus, ProductDetail } from "../types";
import { openProduct, productApi } from "../useProducts";
import { AskForChangeDialog } from "./AskForChangeDialog";
import { CodingNow, Cost, Steps } from "./changeParts";
import { inLine, openChange, storyOf } from "./changes";
import { History } from "./History";
import { Lessons } from "./Lessons";
import { Suggestions } from "./Suggestions";

/** Everything the product manager does: what waits for a person first, then what it is
    doing, what comes next, what it suggests and what is behind it. */
export function WorkTab({ detail }: { detail: ProductDetail }) {
  // In the order given here, so that finished work stands above what is only an idea.
  const inOrder = (...statuses: ChangeStatus[]) =>
    statuses.flatMap((status) =>
      detail.changes.filter((c) => c.status === status),
    );
  const needsYou = inOrder("ready", "plan", "stuck");
  const building = inOrder("building", "coding");
  const queued = inLine(detail.changes);
  const planning = inOrder("planning");
  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-5 space-y-5">
      <AskForChange detail={detail} />
      <div className="grid gap-5 items-start grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
        <Column
          title="Needs you"
          help="Only a person can merge"
          count={needsYou.length}
          empty="Nothing waits for you."
        >
          {needsYou.map((change, i) => (
            <WaitingCard
              key={change.id}
              change={change}
              detail={detail}
              first={i === 0}
            />
          ))}
        </Column>
        <Column
          title="Building"
          help="The product manager builds one at a time. People code beside it"
          count={building.length}
          empty="Nothing is being built. A plan starts here once someone presses Build it."
        >
          {building.map((change) => (
            <BuildingCard key={change.id} change={change} detail={detail} />
          ))}
        </Column>
        <Column
          title="Next"
          help="Fixes come before other changes"
          count={queued.length + planning.length}
          empty="Nothing is planned. Ask for a change, or pick a suggestion."
        >
          {queued.map((change, i) => (
            <WorkCard
              key={change.id}
              change={change}
              detail={detail}
              end={<Pill>{i + 1}</Pill>}
            />
          ))}
          {/* Without a number, because somebody still has to approve the plan. */}
          {planning.map((change) => (
            <WorkCard key={change.id} change={change} detail={detail} />
          ))}
        </Column>
      </div>
      <Suggestions detail={detail} />
      <History detail={detail} />
      <Lessons detail={detail} />
    </div>
  );
}

/** A change that is asked for is meant to be built, and nothing is before the product
    manager is on. So until then this says what to do first. */
function AskForChange({ detail: { product } }: { detail: ProductDetail }) {
  const [asking, setAsking] = useState(false);
  if (product.stage !== "on")
    return (
      <Empty
        action={
          product.mayDecide && (
            <button
              type="button"
              onClick={() => openProduct(product.id, { tab: "setup" })}
              className="b-btn b-btn-secondary"
            >
              {product.stage === "setup" ? "Go on with the setup" : "Set up"}
            </button>
          )
        }
      >
        It has no product manager yet. You can ask for changes once the setup is
        done.
      </Empty>
    );
  return (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="b-btn b-btn-bolster"
      >
        <FaIcon name="plus" className="w-3 h-3" />
        Ask for a change
      </button>
      {asking && (
        <AskForChangeDialog
          product={product}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}

function Column({
  title,
  help,
  count,
  empty,
  children,
}: {
  title: string;
  help: string;
  count: number;
  empty: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-3 min-w-0">
      <div>
        <h2 className="b-h text-base flex items-center gap-2">
          {title}
          {count > 0 && <Pill>{count}</Pill>}
        </h2>
        <Muted className="block mt-0.5">{help}</Muted>
      </div>
      {count ? children : <Empty>{empty}</Empty>}
    </section>
  );
}

function WorkCard({
  change,
  detail,
  end = <ChangeStatusPill change={change} />,
  children,
}: {
  change: Change;
  detail: ProductDetail;
  /** What stands beside the title, when it is not the status. */
  end?: ReactNode;
  children?: ReactNode;
}) {
  const nameOf = usePersonName();
  return (
    <article className="b-card p-4 space-y-3 min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-medium break-words">
            <button
              type="button"
              onClick={() => openChange(change)}
              className="text-left font-medium hover:underline"
              style={{ color: "var(--b-pitch)" }}
            >
              {change.title}
            </button>
          </h3>
          <Muted className="block mt-1">
            {[
              ...storyOf(change, detail, nameOf),
              ...(change.status === "building" &&
              change.approvedBy &&
              !change.coder
                ? [`Build it pressed by ${nameOf(change.approvedBy)}`]
                : []),
            ].join(" · ")}
          </Muted>
        </div>
        {end}
      </div>
      {children}
    </article>
  );
}

/** A change that waits for a person. The answer is given on its own page, where all of
    it can be read first. Only the first card has the main button, so that one stands
    out. */
function WaitingCard({
  change,
  detail,
  first,
}: {
  change: Change;
  detail: ProductDetail;
  first: boolean;
}) {
  return (
    <WorkCard change={change} detail={detail}>
      {change.status === "stuck" && change.note && (
        <p className="text-xs break-words">{change.note}</p>
      )}
      <button
        type="button"
        onClick={() => openChange(change)}
        aria-label={`${change.status === "ready" ? "Review" : "Look"}: ${change.title}`}
        className={`b-btn ${first ? "b-btn-bolster" : "b-btn-secondary"}`}
      >
        {change.status === "ready" ? "Review" : "Look"}
      </button>
    </WorkCard>
  );
}

/** Something that is being made now, by HQ's own agent or by a person who codes it. What
    a person makes costs HQ nothing, so no cost shows there. */
function BuildingCard({
  change,
  detail,
}: {
  change: Change;
  detail: ProductDetail;
}) {
  const { busy, error, run } = useAction();
  return (
    <WorkCard change={change} detail={detail}>
      {change.coder ? (
        <CodingNow change={change} />
      ) : (
        <Steps steps={change.steps} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {change.status === "coding" && (
          <CodeButton change={change} product={detail.product} />
        )}
        {detail.product.mayDecide && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => productApi.stop(change))}
            className="b-btn b-btn-secondary"
          >
            Stop
          </button>
        )}
        {!change.coder && <Cost change={change} />}
      </div>
      <ErrorText>{error}</ErrorText>
    </WorkCard>
  );
}
