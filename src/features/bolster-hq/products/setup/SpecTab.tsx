import { useState } from "react";
import { ErrorText, INPUT_CLASS } from "../../workflows/fields";
import {
  day,
  Empty,
  Muted,
  Pill,
  Section,
  useAction,
  usePersonName,
} from "../parts";
import type { MustKeep, NorthStar, ProductDetail } from "../types";
import { openProduct, productApi } from "../useProducts";
import { EditKeep, KeepDialog } from "./KeepDialog";
import { NorthStarDialog } from "./NorthStarDialog";
import { BusyLine, Button, sentence, useWhoDecides } from "./pieces";
import { StartCount } from "./SetupSteps";
import { UserFlowsSection } from "./UserFlowsSection";

/** Master spec: 3-column Product Charter above the full-width Must-keep contract.
    This is the one copy, and the product manager reads it before each plan. */
export function SpecTab({ detail }: { detail: ProductDetail }) {
  const { product, busy } = detail;
  const { spec } = product;
  const nameOf = usePersonName();
  const text = (field: "purpose" | "always" | "goal") => ({
    text: spec[field],
    may: product.mayDecide,
    onSave: (written: string) =>
      productApi.updateSpec(product.id, { [field]: written }),
  });
  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 sm:px-7 sm:py-5 space-y-4">
      {busy && <BusyLine>{busy}</BusyLine>}

      {/* 3-column Product Charter */}
      <section
        aria-label="Product charter"
        className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch"
      >
        <SpecText
          title="What it is for"
          empty="Nobody wrote down what it is for yet."
          {...text("purpose")}
        >
          <NorthStarPart detail={detail} />
        </SpecText>
        <SpecText
          title="Always"
          empty="No standing aim yet. It is what the product should be, whatever the goal is right now."
          {...text("always")}
        >
          <Compared detail={detail} />
        </SpecText>
        <SpecText
          title="Goal right now"
          empty="No goal yet. Say what should be different, and by when."
          {...text("goal")}
        />
      </section>

      {/* Full-width Must-keep contract */}
      <MustKeeps detail={detail} />
      <UserFlowsSection detail={detail} />

      <Dropped keeps={detail.keeps} />

      {spec.updatedAt && (
        <Muted className="block px-1">
          Master copy, changed {day(spec.updatedAt)} by{" "}
          {spec.updatedBy ? nameOf(spec.updatedBy) : `@${product.handle}`}
        </Muted>
      )}
    </div>
  );
}

/** How many must-keeps show before "Show more". */
const SHOWN = 8;

function MustKeeps({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const who = useWhoDecides(product);
  const kept = detail.keeps.filter((k) => !k.droppedAt);
  const unconfirmed = kept.filter((k) => !k.confirmedAt);
  // The ones nobody confirmed come first. They already hold changes back, and only a
  // person knows whether they are right.
  const sorted = [...unconfirmed, ...kept.filter((k) => k.confirmedAt)];
  const more = sorted.length - SHOWN;

  return (
    <section
      className="rounded-(--b-radius-card) overflow-hidden"
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div
        className="px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3"
        style={{ borderBottom: "1px solid var(--b-line-card)" }}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="b-h text-base">Must keep</h2>
            {kept.length > 0 && <Pill>{kept.length} active</Pill>}
            {unconfirmed.length > 0 && (
              <Pill tone="warn">{unconfirmed.length} to confirm</Pill>
            )}
          </div>
          <Muted className="block mt-1">
            Checked by a second agent before every review. Only {who} can drop
            one.
          </Muted>
        </div>
        {product.mayDecide && (
          <Button
            kind="main"
            icon="plus"
            onClick={() => setAdding(true)}
            className="max-sm:w-full"
          >
            Add a must-keep
          </Button>
        )}
      </div>

      {sorted.length === 0 ? (
        <div className="p-4 sm:p-5">
          <Empty>
            Nothing is written down yet, so nothing is checked. Write down what
            customers do here today and must still be able to do tomorrow.
          </Empty>
        </div>
      ) : (
        <ul className="divide-y divide-(--b-line-card)">
          {(all ? sorted : sorted.slice(0, SHOWN)).map((keep) => (
            <Keep
              key={keep.id}
              productId={product.id}
              keep={keep}
              may={product.mayDecide}
            />
          ))}
        </ul>
      )}

      {more > 0 && (
        <div
          className="px-4 sm:px-5 py-2.5"
          style={{ borderTop: "1px solid var(--b-line-card)" }}
        >
          <Button
            kind="quiet"
            onClick={() => setAll((v) => !v)}
            className="-ml-3"
          >
            {all ? "Show fewer" : `Show ${more} more`}
          </Button>
        </div>
      )}

      {adding && (
        <KeepDialog productId={product.id} onClose={() => setAdding(false)} />
      )}
    </section>
  );
}

function Keep({
  productId,
  keep,
  may,
}: {
  productId: string;
  keep: MustKeep;
  may: boolean;
}) {
  const nameOf = usePersonName();
  const { busy, error, run } = useAction();
  const isUnconfirmed = !keep.confirmedAt;
  return (
    <li
      className="px-4 sm:px-5 py-3.5"
      style={isUnconfirmed ? { background: "var(--b-orange-100)" } : undefined}
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0 grid gap-x-4 gap-y-2 break-words xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_156px] xl:items-start">
          <div className="min-w-0">
            <p
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              {keep.text}
            </p>
            {keep.place && <Muted className="block mt-0.5">{keep.place}</Muted>}
          </div>
          <p
            className="text-xs leading-5 min-w-0"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {keep.why}
          </p>
          <div className="xl:text-right space-y-1">
            {keep.confirmedAt ? (
              <div className="inline-flex flex-col xl:items-end gap-0.5">
                <Pill>Confirmed</Pill>
                <Muted className="block leading-4">
                  {day(keep.confirmedAt)} · {nameOf(keep.confirmedBy)}
                </Muted>
              </div>
            ) : may ? (
              <Button
                disabled={busy}
                onClick={() =>
                  run(() => productApi.confirmKeep(productId, keep.id))
                }
                className="max-sm:w-full"
              >
                Confirm
              </Button>
            ) : (
              <Pill tone="warn">Not confirmed</Pill>
            )}
            <ErrorText>{error}</ErrorText>
          </div>
        </div>
        {may && <EditKeep productId={productId} keep={keep} />}
      </div>
    </li>
  );
}

/** One text of the spec. It is rewritten in place and saved with a button, unlike a
    setting, because a half-finished sentence must not become what plans are based on. */
function SpecText({
  title,
  text,
  empty,
  may,
  onSave,
  children,
}: {
  title: string;
  text: string;
  empty: string;
  may: boolean;
  onSave: (text: string) => Promise<unknown>;
  children?: React.ReactNode;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <Section
      title={title}
      end={
        may &&
        draft === null && (
          <Button
            kind="quiet"
            aria-label={`${text ? "Edit" : "Write"}: ${title}`}
            onClick={() => setDraft(text)}
            className="-my-2 -mr-3"
          >
            {text ? "Edit" : "Write"}
          </Button>
        )
      }
    >
      {draft === null ? (
        <p
          className="text-sm whitespace-pre-wrap break-words"
          style={text ? undefined : { color: "var(--b-pitch-600)" }}
        >
          {text || empty}
        </p>
      ) : (
        <div className="space-y-2">
          <textarea
            // biome-ignore lint/a11y/noAutofocus: the person just pressed Edit to type here
            autoFocus
            rows={4}
            aria-label={title}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className={INPUT_CLASS}
          />
          <div className="flex gap-2">
            <Button
              disabled={busy}
              onClick={async () => {
                if (await run(() => onSave(draft.trim()))) setDraft(null);
              }}
            >
              Save
            </Button>
            <Button kind="quiet" onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </div>
          <ErrorText>{error}</ErrorText>
        </div>
      )}
      {children}
    </Section>
  );
}

function NorthStarPart({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const { northStar, oldNorthStars = [] } = product.spec;
  const [changing, setChanging] = useState(false);
  return (
    <div
      className="space-y-2 pt-3"
      style={{ borderTop: "1px solid var(--b-line-card)" }}
    >
      <div className="flex items-center gap-3">
        <h3 className="b-h text-sm mr-auto">North star</h3>
        {product.mayDecide && (
          <Button
            kind="quiet"
            aria-label={`${northStar ? "Change" : "Type"} the north star`}
            onClick={() => setChanging(true)}
            className="-my-2 -mr-3"
          >
            {northStar ? "Change" : "Type one"}
          </Button>
        )}
      </div>
      {northStar ? (
        <>
          <Star star={northStar} handle={product.handle} />
          <CountAgain detail={detail} />
        </>
      ) : (
        <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
          Not picked yet. It is the one number that says customers get value.
        </p>
      )}
      {oldNorthStars.length > 0 && (
        <div>
          <Muted className="font-medium">Before</Muted>
          <ul>
            {oldNorthStars.map((old) => (
              <li key={old.since + old.name}>
                <Muted className="break-words">
                  {old.name}, from {day(old.since)}
                </Muted>
              </li>
            ))}
          </ul>
        </div>
      )}
      {changing && (
        <NorthStarDialog detail={detail} onClose={() => setChanging(false)} />
      )}
    </div>
  );
}

/** With another north star, Bolster's code still counts the old one. */
function CountAgain({ detail }: { detail: ProductDetail }) {
  const { product, setup } = detail;
  if (product.stage !== "on" || setup.count === "done") return null;
  if (setup.count === "todo")
    return (
      <div className="space-y-2">
        <Muted className="block">
          Bolster does not count it yet, so Health says Not measured.
        </Muted>
        {product.mayDecide && <StartCount detail={detail} main={false} />}
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Muted>The change that counts it is on its way.</Muted>
      <Button
        onClick={() =>
          openProduct(product.id, {
            tab: "work",
            changeId: setup.countChangeId ?? undefined,
          })
        }
      >
        See the change
      </Button>
    </div>
  );
}

function Star({ star, handle }: { star: NorthStar; handle: string }) {
  const nameOf = usePersonName();
  return (
    <div className="break-words">
      <p
        className="text-sm font-medium first-letter:uppercase"
        style={{ color: "var(--b-pitch)" }}
      >
        {star.name}
      </p>
      <Muted className="block mt-0.5">
        {star.why && `${sentence(star.why)} `}Picked {day(star.since)} by{" "}
        {star.pickedBy ? nameOf(star.pickedBy) : `@${handle}`}.
      </Muted>
    </div>
  );
}

/** How far the standing aim is, once the competitors were read. */
function Compared({ detail }: { detail: ProductDetail }) {
  const { rows } = detail.competitors;
  if (rows.length === 0) return null;
  const has = rows.filter((r) => r.ours.answer === "yes").length;
  return (
    <div
      className="space-y-2 pt-3"
      style={{ borderTop: "1px solid var(--b-line-card)" }}
    >
      <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
        It does {has} of the {rows.length} things it is compared on.
      </p>
      <Button
        onClick={() =>
          openProduct(detail.product.id, {
            tab: "health",
            healthTab: "competitors",
          })
        }
      >
        See how it compares
      </Button>
    </div>
  );
}

function Dropped({ keeps }: { keeps: MustKeep[] }) {
  const nameOf = usePersonName();
  const dropped = keeps.filter((k) => k.droppedAt);
  return (
    <Section
      title={
        <>
          Dropped on purpose{" "}
          {dropped.length > 0 && <Pill>{dropped.length}</Pill>}
        </>
      }
    >
      {dropped.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
          Nothing yet. A must-keep you drop moves here, with who, when and why.
        </p>
      ) : (
        <ul className="space-y-3">
          {dropped.map((keep) => (
            <li key={keep.id} className="break-words">
              <p className="text-sm">{keep.text}</p>
              <Muted className="block mt-0.5">
                Dropped {keep.droppedAt && day(keep.droppedAt)} by{" "}
                {nameOf(keep.droppedBy)}. {keep.droppedWhy}
              </Muted>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
