import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import type {
  Change,
  Product,
  ProductTab,
} from "@/features/bolster-hq/products/types";
import {
  openProduct,
  productApi,
} from "@/features/bolster-hq/products/useProducts";
import { openChange } from "@/features/bolster-hq/products/work/changes";
import {
  setPermissionMode,
  usePermissionMode,
} from "@/features/chat/lib/permissionMode";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { AsksPick } from "../agents/AsksPick";
import { modeFor } from "../agents/howItWorks";
import { wordsOf } from "../failure";
import {
  archiveWork,
  isSessionArchived,
  keepHow,
  type LocalWork,
  unarchiveWork,
  useLocalWork,
} from "../localWork";

/** Compact single-line header above the conversation: product breadcrumb
    (`Product > Build > <editable session name>`) on the left, and the sidebar toggle,
    deploy button, and overflow menu on the right.
    Matches the 40px height of the side panel's tab strip so both align cleanly at the top. */
export function WorkHeader({
  product,
  change,
  status,
  children,
  onSync,
  syncing,
  baseBranch,
  onDrop,
  onCleanUp,
}: {
  product: Product;
  change: Change;
  status: string;
  /** The buttons for this moment. */
  children: ReactNode;
  /** Pull latest commits from the base branch into a managed workspace. */
  onSync?: () => void;
  syncing?: boolean;
  baseBranch?: string;
  /** Missing where it cannot be dropped any more. */
  onDrop?: () => void;
  onCleanUp: () => void;
}) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(change.title);
  const [savingTitle, setSavingTitle] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const startEditingTitle = () => {
    setTitleDraft(change.title);
    setEditingTitle(true);
    requestAnimationFrame(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    });
  };

  const commitTitle = async (e?: FormEvent) => {
    e?.preventDefault();
    if (savingTitle) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === change.title) {
      setEditingTitle(false);
      return;
    }
    setSavingTitle(true);
    try {
      await productApi.renameChange(change, trimmed);
      setEditingTitle(false);
    } catch (err) {
      toast.error(wordsOf(err) || "Could not rename session");
    } finally {
      setSavingTitle(false);
    }
  };

  const tabs: { id: ProductTab; name: string }[] = [
    ...(product.stage !== "on"
      ? [{ id: "setup" as const, name: "Set up" }]
      : []),
    { id: "health", name: "Overview" },
    { id: "spec", name: "Master spec" },
    { id: "design", name: "Master design" },
    {
      id: "work",
      name: product.needsYou ? `Build (${product.needsYou})` : "Build",
    },
    { id: "chat", name: "Product chat" },
    { id: "code", name: "Coding desk" },
  ];

  return (
    <header
      className="@container/work shrink-0 h-10 flex items-center gap-1.5 pl-3 pr-2"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <nav
        aria-label="Product breadcrumb"
        className="flex items-center gap-1 min-w-0 flex-1"
      >
        <button
          type="button"
          onClick={() =>
            openProduct(product.id, {
              tab: "code",
              changeId: undefined,
              codingId: undefined,
              settings: false,
            })
          }
          title={`${product.name} — ${change.title}${status ? ` (${status})` : ""}`}
          className="inline-flex items-center gap-1.5 shrink-0 rounded-md px-1.5 py-1 text-sm font-medium b-hover-btn"
          style={{ color: "var(--b-pitch)" }}
        >
          <FaIcon
            name="box"
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: "var(--b-pitch-600)" }}
          />
          <span className="truncate max-w-32">{product.name}</span>
        </button>
        <FaIcon
          name="chevronRight"
          className="w-2.5 h-2.5 shrink-0"
          style={{ color: "var(--b-pitch-600)" }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1 shrink-0 rounded-md px-1.5 py-1 text-sm font-medium b-hover-btn"
              style={{ color: "var(--b-pitch)" }}
            >
              <span>Build</span>
              <FaIcon
                name="chevronDown"
                className="w-2.5 h-2.5 shrink-0"
                style={{ color: "var(--b-pitch-600)" }}
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {tabs.map((item) => (
              <DropdownMenuItem
                key={item.id}
                onSelect={() =>
                  openProduct(product.id, {
                    tab: item.id,
                    changeId: undefined,
                    settings: false,
                    ...(item.id === "code" && { codingId: undefined }),
                  })
                }
              >
                {item.name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() =>
                openProduct(product.id, {
                  changeId: undefined,
                  settings: true,
                })
              }
            >
              Product settings
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <FaIcon
          name="chevronRight"
          className="w-2.5 h-2.5 shrink-0"
          style={{ color: "var(--b-pitch-600)" }}
        />
        {editingTitle ? (
          <form
            onSubmit={(e) => void commitTitle(e)}
            className="min-w-0 flex-1 max-w-xs"
          >
            <input
              ref={titleInputRef}
              type="text"
              value={titleDraft}
              maxLength={140}
              disabled={savingTitle}
              aria-label="Session name"
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setEditingTitle(false);
                }
              }}
              className="w-full min-w-0 rounded-md px-1.5 py-0.5 text-sm font-medium outline-none"
              style={{
                background: "var(--b-cement-100)",
                color: "var(--b-pitch)",
                border: "1px solid var(--b-focus)",
              }}
            />
          </form>
        ) : (
          <button
            type="button"
            onClick={startEditingTitle}
            title="Click to rename session"
            className="group inline-flex items-center gap-1.5 min-w-0 rounded-md px-1.5 py-1 text-sm font-medium b-hover-btn text-left"
            style={{ color: "var(--b-pitch)" }}
          >
            <span className="truncate">{change.title}</span>
            <FaIcon
              name="pencil"
              className="w-2.5 h-2.5 shrink-0 opacity-0 group-hover:opacity-60 transition-opacity"
              style={{ color: "var(--b-pitch-600)" }}
            />
          </button>
        )}
      </nav>
      <div className="ml-auto flex items-center gap-1.5 shrink-0">
        {children}
        <More
          {...{
            change,
            onRename: startEditingTitle,
            onSync,
            syncing,
            baseBranch,
            onDrop,
            onCleanUp,
          }}
        />
      </div>
    </header>
  );
}

/** Can be changed at any moment, also while the agent is at it. */
export function Asks({
  work: { sessionId, harness },
  onError,
}: {
  work: LocalWork;
  onError: (words: string) => void;
}) {
  const isThere = useChatSessionStore((s) =>
    s.sessions.some(({ id }) => id === sessionId),
  );
  const mode = usePermissionMode(sessionId);
  if (!isThere) return null;
  return (
    <AsksPick
      harness={harness}
      mode={mode}
      onPick={(picked) => {
        onError("");
        setPermissionMode(sessionId, picked).then(
          () => keepHow({ harness, mode: modeFor(harness, picked) }),
          (error) => onError(wordsOf(error)),
        );
      }}
    />
  );
}

function More({
  change,
  onRename,
  onSync,
  syncing,
  baseBranch,
  onDrop,
  onCleanUp,
}: {
  change: Change;
  onRename: () => void;
  onSync?: () => void;
  syncing?: boolean;
  baseBranch?: string;
  onDrop?: () => void;
  onCleanUp: () => void;
}) {
  const { prUrl } = change;
  const work = useLocalWork((s) => s.work[change.id]);
  const archived = work ? isSessionArchived(work, change) : false;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More"
          className="b-icon-btn b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="ellipsis" className="w-4 h-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onRename}>Rename session</DropdownMenuItem>
        {onSync && (
          <DropdownMenuItem disabled={syncing} onSelect={onSync}>
            {syncing
              ? `Pulling latest from ${baseBranch || "main"}…`
              : `Pull latest from ${baseBranch || "main"}`}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => openChange(change)}>
          See the change
        </DropdownMenuItem>
        {prUrl && (
          <DropdownMenuItem onSelect={() => void openExternalUrl(prUrl)}>
            Open in GitHub
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {work && (
          <DropdownMenuItem
            onSelect={() =>
              archived ? unarchiveWork(change.id) : archiveWork(change.id)
            }
          >
            {archived ? "Unarchive session" : "Archive session"}
          </DropdownMenuItem>
        )}
        {onDrop && (
          <DropdownMenuItem onSelect={onDrop}>Drop it</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onCleanUp}>
          Take it off this computer
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
