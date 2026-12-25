import { type KeyboardEvent, useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import {
  clearSent,
  editDraft,
  useDraft,
} from "@/features/bolster-hq/products/drafts";
import { Muted, useAction } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import type {
  Change,
  Product,
  ProductRepo,
} from "@/features/bolster-hq/products/types";
import {
  openProduct,
  useProducts,
} from "@/features/bolster-hq/products/useProducts";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { AgentPick } from "../agents/AgentPick";
import { AgentSetup } from "../agents/AgentSetup";
import { AsksPick } from "../agents/AsksPick";
import { useAgentChoice } from "../agents/useAgentChoice";
import { startEngine } from "../agents/useEngine";
import { startWork } from "../startWork";
import { RepoFolderLine } from "./RepoFolderLine";
import { useRepoFolder } from "./useRepoFolder";

const mayChange = ({ repos }: Product) =>
  repos.filter((repo) => repo.access === "change");

/** Everything that is asked before an agent begins: what should change, which agent, how
    much it asks and where the code is. After the first time that is one field and a button.
    What was typed is kept while the person looks at something else.

    The change opens as soon as HQ knows it, and shows the rest of the way. */
export function StartForm({
  product,
  change,
  placeholder,
  usually = "",
  label,
}: {
  product: Product;
  /** null for a new one. */
  change: Change | null;
  placeholder: string;
  /** What the agent is told when the person writes nothing of their own. */
  usually?: string;
  label: string;
}) {
  const repos = mayChange(product);
  // One that was begun stays in the repo it was begun in.
  const own = repos.find(({ repo }) => repo === change?.repo);
  const [repoId, setRepoId] = useState(own?.id ?? repos[0]?.id);
  const repo = repos.find(({ id }) => id === repoId) ?? repos[0];
  if (!repo)
    return (
      <p className="text-sm">
        None of its repos may be changed any more. That is set in the settings
        of the product.
      </p>
    );
  return (
    <StartWith
      key={repo.id}
      {...{ product, change, placeholder, usually, label, repo }}
      choices={change?.branch && own ? [own] : repos}
      onRepo={setRepoId}
    />
  );
}

function StartWith({
  product,
  change,
  placeholder,
  usually,
  label,
  repo,
  choices,
  onRepo,
}: {
  product: Product;
  change: Change | null;
  placeholder: string;
  usually: string;
  label: string;
  repo: ProductRepo;
  choices: ProductRepo[];
  onRepo: (id: string) => void;
}) {
  const draft = `${product.id}:code:${change?.id ?? "new"}`;
  const written = useDraft(draft);
  const { text } = written;
  const agent = useAgentChoice();
  const place = useRepoFolder(repo.repo);
  const { busy, error, run } = useAction();
  const { how, engine } = agent;
  const words = text.trim() || usually;
  const ready = Boolean(words && how && place.folder);

  if (agent.nobody) return <AgentSetup />;

  const start = () =>
    run(async () => {
      if (!how || !place.folder || !words) return;
      const { changeId } = await startWork({
        productId: product.id,
        change,
        repo,
        repoFolder: place.folder,
        how,
        words,
      });
      // The server takes some seconds to answer, and what was typed meanwhile stays.
      clearSent(draft, written);
      // Somebody who went to look at something else meanwhile stays there.
      if (isOnTheDesk(product.id, change?.id))
        openProduct(product.id, { tab: "code", codingId: changeId });
    });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (ready) void start();
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void start();
      }}
    >
      <div className="b-composer p-2">
        <textarea
          // biome-ignore lint/a11y/noAutofocus: it is what people open this page for
          autoFocus
          rows={4}
          value={text}
          onChange={(e) => editDraft(draft, () => ({ text: e.target.value }))}
          onKeyDown={onKeyDown}
          aria-label="What should change?"
          placeholder={placeholder}
          className="block w-full resize-none bg-transparent px-2 py-1.5 text-sm focus-override outline-none [box-shadow:none]"
        />
        <div className="flex flex-wrap items-center gap-1">
          {how && (
            <>
              <AgentPick
                harness={how.harness}
                onPick={(harness) => agent.pick({ harness })}
              />
              <AsksPick
                harness={how.harness}
                mode={how.mode}
                onPick={(mode) => agent.pick({ mode })}
              />
            </>
          )}
          {!how && engine.state !== "failed" && (
            <BusyLine>Looking for your agents</BusyLine>
          )}
          <button
            type="submit"
            disabled={busy || !ready}
            className="b-btn b-btn-bolster ml-auto"
          >
            {busy && <FaIcon name="refresh" className="w-3 h-3" spin />}
            {label}
          </button>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {engine.state === "failed" && (
        <div className="space-y-2">
          <ErrorText>
            What runs the agents on this computer did not start. {engine.why}
          </ErrorText>
          <Button onClick={() => void startEngine()}>Try again</Button>
        </div>
      )}
      {choices.length > 1 && (
        <select
          value={repo.id}
          onChange={(e) => onRepo(e.target.value)}
          aria-label="Repo"
          className="b-input px-3 py-1.5 text-sm"
        >
          {choices.map(({ id, repo: name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      )}
      <RepoFolderLine repo={repo.repo} place={place} />
      {/* The branch is named after the title and keeps that name, so what stands there
          can not be taken back when the change is sent under another one. */}
      {!change && (
        <Muted className="block">
          Whoever can read {repo.repo} on GitHub sees the title once it is sent,
          so name no customers in it.
        </Muted>
      )}
    </form>
  );
}

function isOnTheDesk(productId: string, codingId: string | undefined) {
  const { place } = useProducts.getState();
  return (
    place.page === "product" &&
    place.productId === productId &&
    place.tab === "code" &&
    place.codingId === codingId
  );
}
