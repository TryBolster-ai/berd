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

/** What a person does with a finished change. Only a person merges, never an agent, and
    now they can do it here: HQ used to send everybody to GitHub for it. That way stays,
    for people who like to read there, and for when GitHub refuses HQ. */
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
  const back = () => setDoing(null);

  return (
    <Section title="Your call">
      <p className="text-sm">
        {product.mayDecide
          ? "You decide whether people get this. No agent can merge it."
          : `Only ${who} can merge it here. No agent can.`}
      </p>
      {problems > 0 && (
        <p className="text-sm" style={{ color: "var(--b-danger-ink)" }}>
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
              className="b-btn b-btn-bolster w-full"
            >
              Merge
            </button>
          )}
          {change.prUrl && (
            <GitHubButton
              url={change.prUrl}
              className={`b-btn w-full ${canMerge ? "b-btn-secondary" : "b-btn-bolster"}`}
            >
              Merge on GitHub
            </GitHubButton>
          )}
          <CodeButton
            change={change}
            product={product}
            className="b-btn b-btn-secondary w-full"
          />
          {/* An agent of HQ's makes that change, so there has to be one. */}
          {!lacksManager(product, change) && (
            <button
              type="button"
              onClick={() => setDoing("asking")}
              className="b-btn b-btn-secondary w-full"
            >
              Ask for a change
            </button>
          )}
          {product.mayDecide && (
            <button
              type="button"
              onClick={() => setDoing("dropping")}
              className="b-btn b-btn-ghost w-full"
            >
              Drop it
            </button>
          )}
          <ErrorText>{error}</ErrorText>
        </div>
      )}
    </Section>
  );
}

/** The second yes, when a check did not pass or nothing was checked. It names what is
    open, because "merge anyway" alone says nothing about what a person takes on. It is
    about the version it was asked for: when a newer one arrives meanwhile the server
    refuses, and nobody agrees to something that is not on the screen. */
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

/** Sends the change back with what is still wrong. The same pull request is changed, so
    what was already good about it is kept. That is building, which costs money, so from
    people who may not decide it goes to the chat as a message about this change. */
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
