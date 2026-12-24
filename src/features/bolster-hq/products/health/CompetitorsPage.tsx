import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { PageNeeds } from "../../apps/AppNeeds";
import { usePageMissing } from "../../apps/needs";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import { day, Empty, Muted, Pill, Section, useAction } from "../parts";
import type { ProductDetail } from "../types";
import { openProduct, productApi, useAllPaused } from "../useProducts";
import { CompetitorsEditor } from "./CompetitorsEditor";
import { CompetitorsTable } from "./CompetitorsTable";
import { gapsOf, standing } from "./competitors";

export function CompetitorsPage({
  detail,
  wide,
}: {
  detail: ProductDetail;
  wide: boolean;
}) {
  const { product, competitors, routines, busy } = detail;
  const [editing, setEditing] = useState(false);
  const allPaused = useAllPaused();
  const routine = routines.find((r) => r.kind === "competitors");
  const { rows, readAt } = competitors;
  if (editing)
    return (
      <CompetitorsEditor
        productId={product.id}
        competitors={competitors}
        onClose={() => setEditing(false)}
      />
    );

  const next =
    routine?.enabled && !product.paused && !allPaused && product.stage === "on"
      ? `Next look: ${day(routine.nextAt)}.`
      : "It does not look again by itself.";
  // A look that works leaves a new table just before it ends. When it ends without one,
  // only its note says why nothing changed.
  const failed =
    routine?.lastAt &&
    Date.parse(routine.lastAt) - (readAt ? Date.parse(readAt) : 0) > 60_000
      ? routine.lastNote
      : "";
  const actions = product.mayDecide && (
    <>
      <button
        type="button"
        // A look that is running would change the table under whoever edits it. It
        // cannot be told from its other thinking, so this waits for any of it.
        disabled={busy !== null}
        title={
          busy ? `You can change it when this is done: ${busy}` : undefined
        }
        onClick={() => setEditing(true)}
        className="b-btn b-btn-ghost"
      >
        {rows.length ? "Edit" : "Fill it in yourself"}
      </button>
      <CheckNow productId={product.id} busy={busy} />
    </>
  );
  if (!rows.length)
    return (
      <div className="space-y-4">
        <PageNeeds page="competitors" />
        <Section title={`${product.name} against the best`}>
          <Empty
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {actions}
              </div>
            }
          >
            {readAt
              ? "Its last look at competitors found nothing to compare."
              : "Nobody has compared it with competitors yet."}{" "}
            It reads their own pages and answers yes, no or not sure for each
            thing customers expect. {routine?.lastNote}
          </Empty>
        </Section>
      </div>
    );
  return (
    <div
      className={cn(
        "grid gap-4 items-start",
        wide
          ? "grid-cols-[minmax(0,1fr)_minmax(0,min(416px,38%))]"
          : "grid-cols-[minmax(0,1fr)]",
      )}
    >
      <div className="space-y-4 min-w-0">
        <PageNeeds page="competitors" />
        <section className="b-card overflow-hidden">
          <div className="px-4 pt-4 pb-3 flex flex-wrap items-start gap-3">
            <div className="flex-1 min-w-56">
              <h2 className="b-h text-base">{product.name} against the best</h2>
              <Muted className="block">{standing(rows)}</Muted>
            </div>
            <div className="flex flex-wrap gap-2">{actions}</div>
          </div>
          <CompetitorsTable competitors={competitors} label={product.name} />
        </section>
        <p
          className="flex items-start gap-2 px-0.5"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="search" className="w-3.5 h-3.5 shrink-0 mt-px" />
          <Muted>
            {readAt
              ? `Read on ${day(readAt)} from each company's own pages.`
              : "Filled in by a person."}{" "}
            Press a competitor's answer to see its page. Not sure means their
            pages don't say either way. {next}{" "}
            {failed && `Last look: ${failed}.`}
          </Muted>
        </p>
      </div>
      <div className="space-y-4 min-w-0">
        <Gaps detail={detail} />
        <Coming detail={detail} />
      </div>
    </div>
  );
}

/** Starts a look now. It reads for some minutes on the server, so the answers come by
    themselves later and not when this button is done. Without the account that can look
    things up it waits: a look used to start all the same, and failed after it had been
    paid for. Filling the table in by hand needs no account. */
function CheckNow({
  productId,
  busy: working,
}: {
  productId: string;
  busy: string | null;
}) {
  const { busy, error, run } = useAction();
  const missing = usePageMissing("competitors").length > 0;
  return (
    <div className="space-y-1">
      <button
        type="button"
        disabled={busy || missing || working !== null}
        onClick={() =>
          run(() => productApi.runRoutine(productId, "competitors"))
        }
        className="b-btn b-btn-secondary"
      >
        <FaIcon name="refresh" className="w-3.5 h-3.5" />
        {working ?? "Check now"}
      </button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** What others have and this product does not. Anyone may ask for one, because asking
    starts a talk and not work. */
function Gaps({ detail: { product, competitors } }: { detail: ProductDetail }) {
  const gaps = gapsOf(competitors);
  const { busy, error, run } = useAction();
  const ask = (name: string, have: string[]) =>
    run(async () => {
      await productApi.say(product.id, {
        text: `We do not have "${name}", and ${have.join(", ")} ${have.length === 1 ? "does" : "do"}. Please suggest how we could do it.`,
      });
      // The answer comes in the chat.
      openProduct(product.id, { tab: "chat" });
    });
  return (
    <Section
      title={
        <>
          Gaps to fill <Pill>{gaps.length}</Pill>
        </>
      }
    >
      {gaps.length ? (
        <ul className="divide-y divide-(--b-line-card)">
          {gaps.map(({ name, have }) => (
            <li key={name} className="flex items-center gap-3 py-2.5">
              <div className="flex-1 min-w-0">
                <p
                  className="text-sm font-medium break-words"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {name}
                </p>
                <Muted className="block">
                  {have.length} of {competitors.names.length}{" "}
                  {competitors.names.length === 1
                    ? "competitor has it"
                    : "competitors have it"}
                </Muted>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => ask(name, have)}
                aria-label={`Ask for it: ${name}`}
                className="b-btn b-btn-secondary"
              >
                Ask for it
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>
          No gaps. Nothing here is a yes for a competitor and a no for us.
        </Empty>
      )}
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

function Coming({ detail: { competitors } }: { detail: ProductDetail }) {
  const coming = competitors.rows.filter((r) => r.ours.answer === "coming");
  if (!coming.length) return null;
  return (
    <Section
      title={
        <>
          Already being built <Pill>{coming.length}</Pill>
        </>
      }
    >
      <ul className="divide-y divide-(--b-line-card)">
        {coming.map(({ name, ours }) => (
          <li key={name} className="flex items-center gap-3 py-2.5">
            <div className="flex-1 min-w-0">
              <p
                className="text-sm font-medium break-words"
                style={{ color: "var(--b-pitch)" }}
              >
                {name}
              </p>
              <Muted className="block">
                {ours.note || "Not with customers yet"}
              </Muted>
            </div>
            <Pill tone="info">Coming</Pill>
          </li>
        ))}
      </ul>
    </Section>
  );
}
