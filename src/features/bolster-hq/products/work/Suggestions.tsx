import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import { Empty, Muted, Pill, Section, useAction } from "../parts";
import type { Change, Product, ProductDetail } from "../types";
import { openProduct, productApi } from "../useProducts";
import { DropForm } from "./changeParts";
import { HowDialog } from "./HowDialog";

/** What the product manager thinks is worth doing, each as a problem, a solution and
    the proof. A plan costs money to write, so none starts from here by itself unless
    the product's settings let it. */
export function Suggestions({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const ideas = detail.changes.filter((c) => c.status === "suggested");
  // Only when there is a recording to see.
  const recorded = detail.people.some((p) => p.recordingUrl);
  // Hide empty Suggestions card to avoid visual clutter when there are no ideas yet.
  if (!ideas.length && !recorded) return null;
  return (
    <Section
      title={<>Suggestions {ideas.length > 0 && <Pill>{ideas.length}</Pill>}</>}
      help={
        product.settings.build === "ask"
          ? "Nothing starts until you press Make a plan."
          : "Its settings let it start on these by itself."
      }
      end={
        recorded && (
          <button
            type="button"
            onClick={() =>
              openProduct(product.id, { tab: "health", healthTab: "sessions" })
            }
            className="b-btn b-btn-ghost"
          >
            <FaIcon name="play" className="w-3 h-3" />
            See the recordings
          </button>
        )
      }
    >
      {ideas.length ? (
        <ul>
          {ideas.map((idea) => (
            <Suggestion key={idea.id} idea={idea} product={product} />
          ))}
        </ul>
      ) : (
        <Empty>
          No suggestions now. Ask it in the chat what to work on next.
        </Empty>
      )}
    </Section>
  );
}

/** Anyone may ask for its plan, because a plan changes nothing. Putting it away is for
    people who may decide, because it is gone from this list for everybody. So is having
    several agents plan it, because of what that costs. */
function Suggestion({ idea, product }: { idea: Change; product: Product }) {
  const { busy, error, run } = useAction();
  const [dropping, setDropping] = useState(false);
  const [choosing, setChoosing] = useState(false);
  return (
    <li
      aria-label={idea.title}
      className="py-3 border-t first:border-t-0 border-(--b-line-card) space-y-2"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
        <dl className="flex-1 basis-80 min-w-0 text-sm space-y-1">
          {[
            ["Problem", idea.problem || idea.title],
            ["Solution", idea.solution],
          ].map(
            ([name, text]) =>
              text && (
                <div key={name} className="flex gap-3">
                  <dt
                    className="w-15 shrink-0"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    {name}
                  </dt>
                  <dd className="min-w-0 break-words">{text}</dd>
                </div>
              ),
          )}
        </dl>
        {idea.proof && (
          <Muted className="basis-52 leading-5 break-words">{idea.proof}</Muted>
        )}
        {!dropping && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => productApi.makePlan(idea))}
              className="b-btn b-btn-secondary"
            >
              Make a plan
            </button>
            {product.mayDecide && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setChoosing(true)}
                  className="b-btn b-btn-ghost"
                >
                  Options
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDropping(true)}
                  className="b-btn b-btn-ghost"
                >
                  Not now
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {dropping && (
        <DropForm
          change={idea}
          label="Not now"
          onCancel={() => setDropping(false)}
        />
      )}
      <ErrorText>{error}</ErrorText>
      {choosing && (
        <HowDialog
          change={idea}
          product={product}
          onClose={() => setChoosing(false)}
        />
      )}
    </li>
  );
}
