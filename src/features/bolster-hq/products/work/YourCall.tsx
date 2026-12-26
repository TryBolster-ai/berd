import { lacksManager } from "@hq-shared/products/changes.mjs";
import { useState } from "react";
import { ErrorText, INPUT_CLASS } from "../../workflows/fields";
import { CodeButton } from "../code/CodeButton";
import { Muted, plural, Section, useAction } from "../parts";
import { useWhoDecides } from "../setup/pieces";
import type { Change, ProductDetail } from "../types";
import { openProduct, productApi } from "../useProducts";
import { CheckLines, DropForm, GitHubButton } from "./changeParts";
import { mayMerge, passedChecks, repoOf } from "./changes";
import { HqRelease } from "./HqRelease";

type Doing = "merging" | "asking" | "dropping" | "merged";

/** What a person does with a finished change. Only a person merges, never an agent. */
export function YourCall({
  detail: { product },
  change,
}: {
  detail: ProductDetail;
  change: Change;
}) {
  const [doing, setDoing] = useState<Doing | null>(null);
  const { busy, error, run } = useAction();
  const who = useWhoDecides(product);
  const problems = change.checks.filter((c) => c.state === "problem").length;
  const waiting = change.checks.some((c) => c.state === "waiting");
  const canMerge = mayMerge(change, product);
  const showAskForChange = !lacksManager(product, change);
  const back = () => setDoing(null);

  return (
    <Section title="Your call">
      <Muted className="block leading-5">
        {product.mayDecide
          ? "Merging sends this pull request to main. Only a person can merge."
          : `Only ${who} can merge it here. No agent can.`}
      </Muted>
      {problems > 0 && (
        <p className="text-xs" style={{ color: "var(--b-danger-ink)" }}>
          {plural(problems, "check")} found a problem. Read it before you merge.
        </p>
      )}
      {!problems && waiting && (
        <Muted className="block">Some checks are still going</Muted>
      )}
      {repoOf(change, product)?.isHq && <HqRelease change={change} />}
      {doing === "merged" ? (
        <Muted className="block">It is merged. This page follows soon.</Muted>
      ) : doing === "merging" ? (
        <MergeAnyway
          change={change}
          onMerged={() => setDoing("merged")}
          onCancel={back}
        />
      ) : doing === "asking" ? (
        <AskForMore
          change={change}
          mayDecide={product.mayDecide}
          onClose={back}
        />
      ) : doing === "dropping" ? (
        <DropForm change={change} label="Drop it" onCancel={back} />
      ) : (
        <div className="flex flex-col gap-2">
          {canMerge && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!passedChecks(change)) setDoing("merging");
                else if (await run(() => productApi.merge(change)))
                  setDoing("merged");
              }}
              className="b-btn b-btn-bolster w-full h-9.5 text-sm"
            >
              Merge
            </button>
          )}
          {change.prUrl && (
            <GitHubButton
              url={change.prUrl}
              className={`b-btn w-full ${canMerge ? "b-btn-secondary" : "b-btn-bolster h-9.5 text-sm"}`}
            >
              Merge on GitHub
            </GitHubButton>
          )}

          <div
            className={
              showAskForChange
                ? "grid grid-cols-2 gap-2"
                : "flex flex-col gap-2"
            }
          >
            {showAskForChange && (
              <button
                type="button"
                onClick={() => setDoing("asking")}
                className="b-btn b-btn-secondary w-full"
              >
                Ask for a change
              </button>
            )}
            <CodeButton
              change={change}
              product={product}
              className="b-btn b-btn-secondary w-full"
            />
          </div>

          {product.mayDecide && (
            <button
              type="button"
              onClick={() => setDoing("dropping")}
              className="b-btn w-full"
              style={{
                background: "var(--b-white)",
                border: "1px solid var(--b-line-card)",
                color: "var(--b-danger-ink)",
              }}
            >
              Drop it
            </button>
          )}
          <ErrorText>{error}</ErrorText>

          {change.prNumber !== null && (
            <div
              className="px-3 py-2 rounded-(--b-radius) text-xs"
              style={{
                background: "var(--b-cement-200)",
                color: "var(--b-pitch-600)",
              }}
            >
              PR #{change.prNumber}
              {change.branch ? ` · ${change.branch}` : ""}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

/** The second yes, when a check did not pass or nothing was checked. */
function MergeAnyway({
  change,
  onMerged,
  onCancel,
}: {
  change: Change;
  onMerged: () => void;
  onCancel: () => void;
}) {
  const [asked] = useState(change);
  const { busy, error, run } = useAction();
  const open = asked.checks.filter((c) => c.state !== "ok");
  return (
    <fieldset className="space-y-3 min-w-0">
      <legend
        className="text-sm font-medium mb-1.5"
        style={{ color: "var(--b-pitch)" }}
      >
        Merge it anyway?
      </legend>
      {open.length ? (
        <CheckLines checks={open} />
      ) : (
        <Muted className="block">Nothing was checked</Muted>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (await run(() => productApi.merge(asked, { anyway: true })))
              onMerged();
          }}
          className="b-btn b-btn-bolster"
        >
          Merge anyway
        </button>
        <button type="button" onClick={onCancel} className="b-btn b-btn-ghost">
          Cancel
        </button>
      </div>
    </fieldset>
  );
}

/** Sends the change back with what is still wrong. */
function AskForMore({
  change,
  mayDecide,
  onClose,
}: {
  change: Change;
  mayDecide: boolean;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const { busy, error, run } = useAction();
  const text = typed.trim();
  const send = () =>
    run(async () => {
      if (mayDecide) {
        await productApi.askForMore(change, text);
        onClose();
        return;
      }
      await productApi.say(change.productId, { text, changeId: change.id });
      openProduct(change.productId, { tab: "chat" });
    });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-2"
    >
      <textarea
        rows={4}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        aria-label="What should be different?"
        placeholder="What should be different?"
        className={INPUT_CLASS}
      />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || !text}
          className="b-btn b-btn-bolster"
        >
          Send
        </button>
        <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
          Cancel
        </button>
      </div>
    </form>
  );
}
