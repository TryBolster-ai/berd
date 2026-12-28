import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { usePageMissing } from "../../apps/needs";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import { Muted, plural, useAction } from "../parts";
import type { PmMessage, ProductDetail } from "../types";
import { productApi } from "../useProducts";
import { BaselineStep } from "./BaselineStep";
import { BusyLine, Button, useWhoDecides } from "./pieces";
import { CountStep, NorthStarStep, ReposStep } from "./SetupSteps";

/** Collapsible inline setup checklist rendered at the top of Product Overview whenever
    `product.stage !== "on"`, replacing the former standalone "Set up" tab. Disappears
    automatically once the product manager is turned on. */
export function SetupInlineCard({ detail }: { detail: ProductDetail }) {
  const { product, setup, busy, messages } = detail;
  const [expanded, setExpanded] = useState(true);
  const { busy: starting, error, run } = useAction();
  const who = useWhoDecides(product);
  const blocked = usePageMissing("product").length > 0;

  if (product.stage === "on") return null;

  const counted = setup.count === "done";
  const written = setup.baseline === "done";
  const completedCount = [
    setup.repos,
    setup.northStar,
    counted,
    written,
  ].filter(Boolean).length;
  const mayWrite =
    counted || setup.count === "ready" || setup.baseline !== "todo";
  const first = [setup.repos, setup.northStar, counted, written].indexOf(false);
  const readyToTurnOn = product.stage === "setup" && setup.left.length === 0;
  const problem = lastProblem(messages);

  return (
    <section
      aria-label="Product setup"
      className="rounded-(--b-radius-card) overflow-hidden"
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div
        className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3"
        style={
          expanded
            ? { borderBottom: "1px solid var(--b-line-card)" }
            : undefined
        }
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex items-center gap-2.5 min-w-0 text-left flex-1"
        >
          <span className="w-4 h-4 inline-flex items-center justify-center shrink-0">
            <FaIcon
              name="chevronRight"
              className={cn(
                "w-3 h-3 transition-transform duration-200 motion-reduce:transition-none",
                expanded && "rotate-90",
              )}
            />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="text-sm font-medium"
                style={{ color: "var(--b-pitch)" }}
              >
                {product.stage === "off"
                  ? `Set up ${product.name}`
                  : `Finish setting up ${product.name}`}
              </span>
              {product.stage === "setup" && (
                <Muted className="tabular-nums">
                  {completedCount} of 4 steps complete
                </Muted>
              )}
            </div>
            {busy ? (
              <BusyLine>{busy}</BusyLine>
            ) : problem ? (
              <ErrorText>{problem}</ErrorText>
            ) : (
              <Muted className="block mt-0.5">
                {product.stage === "off"
                  ? "Connect a repo, pick a metric, and turn on automated tracking."
                  : readyToTurnOn
                    ? "Everything is ready — turn on the product manager."
                    : `${plural(setup.left.length, "step")} left · Disappears once turned on`}
              </Muted>
            )}
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {product.stage === "off" && product.mayDecide && (
            <Button
              kind="main"
              disabled={starting || blocked}
              onClick={() => void run(() => productApi.startSetup(product.id))}
            >
              Start setup
            </Button>
          )}
          {readyToTurnOn && product.mayDecide && (
            <Button
              kind="main"
              disabled={starting}
              onClick={() => void run(() => productApi.finishSetup(product.id))}
            >
              Turn on
            </Button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="b-btn b-btn-ghost text-xs"
          >
            {expanded ? "Hide steps" : "Show steps"}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-4 sm:p-5 space-y-4">
          {error && <ErrorText>{error}</ErrorText>}
          {product.stage === "off" ? (
            <div className="space-y-2.5 text-sm">
              <ul
                className="space-y-1.5"
                style={{ color: "var(--b-pitch-600)" }}
              >
                <li>
                  Reads the repository and documents what the product does
                  today.
                </li>
                <li>
                  Triages bugs &amp; feature requests, writes plans, and builds
                  approved changes.
                </li>
                <li>
                  Tracks product usage over time. A person always approves
                  merges.
                </li>
              </ul>
              {!product.mayDecide && (
                <Muted className="block">Ask {who} to start setup.</Muted>
              )}
              {blocked && (
                <Muted className="block">
                  Connect what is missing above before starting setup.
                </Muted>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <ReposStep
                detail={detail}
                done={setup.repos}
                main={first === 0}
              />
              <NorthStarStep
                detail={detail}
                done={setup.northStar}
                waitsFor={setup.repos ? undefined : 1}
                main={first === 1}
              />
              <CountStep
                detail={detail}
                done={counted}
                waitsFor={setup.northStar ? undefined : 2}
                main={first === 2}
              />
              <BaselineStep
                detail={detail}
                done={written}
                waitsFor={mayWrite ? undefined : 3}
                main={first === 3}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function lastProblem(messages: PmMessage[]) {
  const last = messages.at(-1);
  return last?.failed && !last.authorId ? last.text : "";
}
