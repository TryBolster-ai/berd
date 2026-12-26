import {
  type ClipboardEvent,
  type KeyboardEvent,
  useCallback,
  useId,
  useRef,
  useState,
} from "react";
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
import { useAttachmentDropTarget } from "@/features/chat/hooks/useAttachmentDropTarget";
import { useChatInputAttachments } from "@/features/chat/hooks/useChatInputAttachments";
import { useChatInputFilePicker } from "@/features/chat/hooks/useChatInputFilePicker";
import { useMentionHandlers } from "@/features/chat/hooks/useMentionHandlers";
import { getImageFilesFromClipboardItems } from "@/features/chat/lib/clipboardAttachments";
import { ChatInputAttachments } from "@/features/chat/ui/ChatInputAttachments";
import { MentionAutocomplete } from "@/features/chat/ui/MentionAutocomplete";
import { cn } from "@/shared/lib/cn";
import { Popover, PopoverAnchor } from "@/shared/ui/popover";
import { AgentPick } from "../agents/AgentPick";
import { AgentSetup } from "../agents/AgentSetup";
import { AsksPick } from "../agents/AsksPick";
import { EffortPick } from "../agents/EffortPick";
import { useAgentChoice } from "../agents/useAgentChoice";
import { startEngine } from "../agents/useEngine";
import { workOn } from "../localWork";
import { startWork } from "../startWork";
import { HQ_MANAGED_REPO } from "../workFolder";

const mayChange = ({ repos }: Product) =>
  repos.filter((repo) => repo.access === "change");

/** Everything that is asked before an agent begins: what should change, pictures and files,
    which agent and thinking effort, and how much it asks. Git and GitHub run inside Bolster HQ
    using the company's GitHub connection — it used to ask for a local `git clone` folder on
    this computer first. What was typed is kept while the person looks at something else.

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
  const setText = useCallback(
    (next: string | ((prev: string) => string)) => {
      editDraft(draft, (prev) => ({
        text: typeof next === "function" ? next(prev.text) : next,
      }));
    },
    [draft],
  );
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const [attachingCount, setAttachingCount] = useState(0);
  const {
    attachments,
    addBrowserFiles,
    addPathAttachments,
    removeAttachment,
    clearAttachments,
  } = useChatInputAttachments();

  const runAttachmentWork = useCallback((task: () => Promise<void>) => {
    setAttachingCount((n) => n + 1);
    void task().finally(() => {
      setAttachingCount((n) => Math.max(0, n - 1));
    });
  }, []);

  const agent = useAgentChoice();
  const existingFolder = change ? workOn(change.id)?.folder : undefined;
  const { busy, error, run } = useAction();
  const { how, engine } = agent;

  const {
    mentionOpen,
    atMentionCategory,
    mentionSelectedIndex,
    filteredPersonas,
    filteredSkills,
    filteredFiles,
    fileMentionsLoading,
    fileMentionsError,
    detectMention,
    dismissMention,
    navigateMention,
    setAtMentionCategory,
    handleMentionCategoryKey,
    confirmMention,
    handleMentionConfirm,
  } = useMentionHandlers({
    personas: [],
    fileMentionProjectDirs: existingFolder ? [existingFolder] : undefined,
    skillsEnabled: false,
    fileMentionsEnabled: Boolean(existingFolder),
    text,
    setText,
    textareaRef,
    onFileMentionSelect: (file) => {
      runAttachmentWork(() => addPathAttachments([file.resolvedPath]));
    },
  });
  const mentionListboxId = useId();

  const { isAttachmentDragOver } = useAttachmentDropTarget({
    disabled: busy,
    targetRef: composerRef,
    bindTargetEvents: true,
    onDropFiles: (files) => {
      runAttachmentWork(() => addBrowserFiles(files));
    },
    onDropPaths: (paths) => {
      runAttachmentWork(() => addPathAttachments(paths));
    },
  });

  const { handleAttachFiles } = useChatInputFilePicker({
    disabled: busy,
    addPathAttachments,
  });

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = getImageFilesFromClipboardItems(e.clipboardData.items);
    if (files.length === 0) return;
    e.preventDefault();
    runAttachmentWork(() => addBrowserFiles(files));
  };

  const fallbackAttachmentPrompt =
    attachments.length > 0 ? `Look at ${attachments[0].name}` : "";
  const words = text.trim() || usually || fallbackAttachmentPrompt;
  const ready = Boolean(words && how && attachingCount === 0);

  if (agent.nobody) return <AgentSetup />;

  const start = () =>
    run(async () => {
      if (!how || !words || attachingCount > 0) return;
      const pendingAttachments =
        attachments.length > 0 ? [...attachments] : undefined;
      const { changeId } = await startWork({
        productId: product.id,
        change,
        repo,
        repoFolder: HQ_MANAGED_REPO,
        how,
        words,
        attachments: pendingAttachments,
      });
      // The server takes some seconds to answer, and what was typed meanwhile stays.
      clearSent(draft, written);
      clearAttachments();
      // Somebody who went to look at something else meanwhile stays there.
      if (isOnTheDesk(product.id, change?.id))
        openProduct(product.id, { tab: "code", codingId: changeId });
    });

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const isComposing =
      e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229;
    if (!isComposing && handleMentionCategoryKey(e.nativeEvent)) {
      e.preventDefault();
      return;
    }
    if (mentionOpen && !isComposing) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismissMention();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        navigateMention(e.key === "ArrowDown" ? "down" : "up");
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const item = confirmMention();
        if (item) handleMentionConfirm(item);
        return;
      }
      if (
        e.key === "Tab" &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        const item = confirmMention();
        if (item) {
          e.preventDefault();
          handleMentionConfirm(item, { completeDirectories: true });
          return;
        }
      }
    }
    if (e.key !== "Enter" || e.shiftKey || isComposing) return;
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
      <div
        ref={composerRef}
        className={cn(
          "b-composer relative p-2",
          isAttachmentDragOver && "ring-2 ring-[var(--b-bolster)]",
        )}
      >
        {isAttachmentDragOver && (
          <div
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl text-sm font-medium"
            style={{ background: "rgba(0,0,0,0.06)" }}
          >
            Drop pictures or files to attach
          </div>
        )}
        {attachments.length > 0 && (
          <div className="max-h-36 overflow-y-auto px-2 pb-1">
            <ChatInputAttachments
              attachments={attachments}
              onRemove={removeAttachment}
            />
          </div>
        )}
        <Popover open={mentionOpen}>
          <PopoverAnchor asChild>
            <textarea
              ref={textareaRef}
              // biome-ignore lint/a11y/noAutofocus: it is what people open this page for
              autoFocus
              rows={4}
              value={text}
              onChange={(e) => {
                const value = e.target.value;
                setText(value);
                const cursor = e.target.selectionStart ?? value.length;
                detectMention(value, cursor);
              }}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              aria-label="What should change?"
              aria-controls={mentionOpen ? mentionListboxId : undefined}
              placeholder={placeholder}
              className="block w-full resize-none bg-transparent px-2 py-1.5 text-sm focus-override outline-none [box-shadow:none]"
            />
          </PopoverAnchor>
          <MentionAutocomplete
            isOpen={mentionOpen}
            filteredPersonas={filteredPersonas}
            filteredSkills={filteredSkills}
            filteredFiles={filteredFiles}
            atCategory={atMentionCategory}
            onAtCategoryChange={setAtMentionCategory}
            selectedIndex={mentionSelectedIndex}
            onSelectPersona={(persona) =>
              handleMentionConfirm({ type: "persona", persona })
            }
            onSelectSkill={(skill) =>
              handleMentionConfirm({ type: "skill", skill })
            }
            onSelectFile={(file) =>
              handleMentionConfirm({ type: "file", file })
            }
            onDismiss={dismissMention}
            listboxId={mentionListboxId}
            pathsLoading={fileMentionsLoading}
            pathsError={fileMentionsError}
          />
        </Popover>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => runAttachmentWork(handleAttachFiles)}
            title="Attach pictures or files (or type @ for files in the repo)"
            aria-label="Attach pictures or files"
            className="b-icon-btn"
          >
            <FaIcon name="paperclip" className="w-3.5 h-3.5" />
          </button>
          {how && (
            <>
              <AgentPick
                harness={how.harness}
                onPick={(harness) => agent.pick({ harness })}
              />
              <EffortPick
                effort={how.effort}
                onPick={(effort) => agent.pick({ effort })}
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
            {(busy || attachingCount > 0) && (
              <FaIcon name="refresh" className="w-3 h-3" spin />
            )}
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
      <Muted className="block">
        Git and GitHub for {repo.repo} run inside Bolster HQ automatically.
      </Muted>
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
