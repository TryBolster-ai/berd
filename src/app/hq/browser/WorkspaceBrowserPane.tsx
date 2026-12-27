import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { AppLogo } from "@/features/bolster-hq/apps/AppLogo";
import {
  hostLabelOf,
  isAwayFromSaved,
  useWorkspaceBrowser,
  type WorkspaceBrowserTab,
} from "@/features/bolster-hq/browser/useWorkspaceBrowser";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { cn } from "@/shared/lib/cn";
import { addressOf, hostOf } from "./address";
import { MoreMenu } from "./MoreMenu";
import { OPEN_OUTSIDE } from "./OpenOutside";
import { PageView } from "./PageView";
import { addressOutside, hasOneBefore } from "./page";
import { movePage, openPage, setWide, useHasBrowser, usePage } from "./pages";

const WORKSPACE_CHANGE_ID = "hq-workspace-browser";

function pageIdFor(tabId: string): string {
  return `ws:${tabId}`;
}

/** Arc-style native embedded browser pane for Bolster HQ's main stage and split screen.
    Reuses HQ's macOS WKWebView host (`PageView` + `pages.ts`) so pinned apps like GitHub,
    Linear, Gmail, and arbitrary URLs run directly beside the sidebar with isolated cookies,
    automatic cover snapshots when HQ overlays open, and zero external browser context switching. */
export default function WorkspaceBrowserPane({
  tab,
  isSplit,
}: {
  tab: WorkspaceBrowserTab;
  isSplit: boolean;
}) {
  const pageId = pageIdFor(tab.id);
  const hasBrowser = useHasBrowser();
  const page = usePage(pageId);
  const toggleSplit = useWorkspaceBrowser((s) => s.toggleSplit);
  const closeBrowser = useWorkspaceBrowser((s) => s.closeBrowser);
  const updateTabMeta = useWorkspaceBrowser((s) => s.updateTabMeta);
  const pendingNav = useWorkspaceBrowser((s) => s.pendingNav[tab.id]);
  const clearPendingNav = useWorkspaceBrowser((s) => s.clearPendingNav);
  const sidebarItem = useBolsterHqStore((s) =>
    tab.sidebarItemId
      ? s.sidebarItems.find((i) => i.id === tab.sidebarItemId)
      : undefined,
  );
  const changeSidebar = useBolsterHqStore((s) => s.changeSidebar);
  const isPrivateTab = Boolean(sidebarItem?.private);
  const authScope = sidebarItem?.authScope;
  const savedUrl = sidebarItem?.url;

  // Ensure the native page exists whenever a tab is opened or switched to.
  useEffect(() => {
    if (hasBrowser === false) return;
    if (!page) {
      openPage(WORKSPACE_CHANGE_ID, { url: tab.url }, pageId);
    }
  }, [hasBrowser, page, pageId, tab.url]);

  // Honor explicit "Return to saved location" requests from the sidebar or toolbar.
  useEffect(() => {
    if (!pendingNav || hasBrowser === false) return;
    if (page) {
      movePage(pageId, { to: { url: pendingNav.url } });
    } else {
      openPage(WORKSPACE_CHANGE_ID, { url: pendingNav.url }, pageId);
    }
    clearPendingNav(tab.id, pendingNav.nonce);
  }, [clearPendingNav, hasBrowser, page, pageId, pendingNav, tab.id]);

  // Keep the store's title/url in sync as the user browses inside the tab.
  useEffect(() => {
    if (!page) return;
    const nextUrl = page.address || tab.url;
    const nextTitle = page.title?.trim() || tab.title;
    if (nextUrl !== tab.url || nextTitle !== tab.title) {
      updateTabMeta(tab.id, {
        url: nextUrl,
        title: nextTitle,
      });
    }
  }, [page, tab.id, tab.title, tab.url, updateTabMeta]);

  const [editingUrl, setEditingUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const [isWrong, setWrong] = useState(false);
  const wrongId = useId();
  const urlInputRef = useRef<HTMLInputElement>(null);

  const currentUrl = (page && addressOutside(page)) || tab.url;
  const awayFromSaved = Boolean(
    savedUrl && isAwayFromSaved(savedUrl, currentUrl),
  );
  const host = hostOf(currentUrl) || currentUrl;
  const displayTitle = page?.title?.trim() || tab.title || host;
  const loading = page?.loading ?? false;
  const canGoBack = page ? page.canGoBack || hasOneBefore(page) : false;
  const canGoForward = page?.canGoForward ?? false;
  const isWide = page?.isWide ?? false;

  const beginEditUrl = () => {
    setUrlDraft(currentUrl);
    setWrong(false);
    setEditingUrl(true);
    requestAnimationFrame(() => {
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
    });
  };

  const submitUrl = (e: FormEvent) => {
    e.preventDefault();
    const resolved = addressOf(urlDraft);
    if (!resolved) {
      setWrong(true);
      return;
    }
    setWrong(false);
    setEditingUrl(false);
    if (page) {
      movePage(pageId, { to: { url: resolved } });
    } else {
      openPage(WORKSPACE_CHANGE_ID, { url: resolved }, pageId);
    }
    updateTabMeta(tab.id, { url: resolved });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      toast.message("Link copied");
    } catch {
      toast.error("Could not copy link");
    }
  };

  return (
    <div
      className="flex h-full w-full min-h-0 min-w-0 flex-col"
      style={{ background: "var(--b-page)" }}
    >
      {/* Minimal Arc-style browser toolbar */}
      <div
        className="shrink-0 flex flex-wrap items-center gap-1.5 px-2.5 py-1.5"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        {/* Navigation controls */}
        <div className="flex items-center gap-0.5">
          <BarButton
            icon="arrowLeft"
            label="Back"
            disabled={!canGoBack}
            onClick={() => movePage(pageId, "back")}
          />
          <BarButton
            icon="arrowRight"
            label="Forward"
            disabled={!canGoForward}
            onClick={() => movePage(pageId, "forward")}
          />
          <BarButton
            icon={loading ? "x" : "refresh"}
            label={loading ? "Stop loading" : "Reload"}
            disabled={!page}
            onClick={() => movePage(pageId, loading ? "stop" : "reload")}
          />
        </div>

        {/* Center Arc URL pill / bloomed address bar */}
        <div className="flex-1 min-w-0">
          {editingUrl ? (
            <form onSubmit={submitUrl} className="flex items-center gap-1">
              <input
                ref={urlInputRef}
                type="text"
                value={urlDraft}
                spellCheck={false}
                aria-label="Address"
                aria-invalid={isWrong || undefined}
                aria-describedby={isWrong ? wrongId : undefined}
                onChange={(e) => {
                  setUrlDraft(e.target.value);
                  if (isWrong) setWrong(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setEditingUrl(false);
                    setWrong(false);
                  }
                }}
                onBlur={() => {
                  setEditingUrl(false);
                  setWrong(false);
                }}
                placeholder="Enter a web address…"
                className="w-full min-w-0 rounded-(--b-radius-control) px-2.5 py-1 text-xs outline-none"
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
              onClick={beginEditUrl}
              title={currentUrl}
              className="group flex w-full min-w-0 items-center gap-2 rounded-(--b-radius-control) px-2.5 py-1 text-left transition b-hover-btn"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-line-card)",
              }}
            >
              <AppLogo
                appId={tab.appId}
                name={displayTitle}
                url={currentUrl}
                size={16}
              />
              <span
                className="truncate text-xs font-medium"
                style={{ color: "var(--b-pitch)" }}
              >
                {displayTitle}
              </span>
              {host && host.toLowerCase() !== displayTitle.toLowerCase() && (
                <span
                  className="hidden sm:inline truncate text-[11px]"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {host}
                </span>
              )}
              {isPrivateTab && (
                <span
                  className="hidden md:inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium shrink-0"
                  style={{
                    background: "var(--b-cement-200)",
                    color: "var(--b-pitch-600)",
                  }}
                >
                  <FaIcon name="lock" className="w-2.5 h-2.5" />
                  Private
                </span>
              )}
              {!isPrivateTab &&
                authScope &&
                tab.appId &&
                tab.appId !== "github" && (
                  <span
                    className="hidden md:inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium shrink-0"
                    style={{
                      background: "var(--b-cement-200)",
                      color: "var(--b-pitch-600)",
                    }}
                  >
                    <FaIcon
                      name={authScope === "company" ? "shield" : "user"}
                      className="w-2.5 h-2.5"
                    />
                    {authScope === "company"
                      ? "Company Vault"
                      : "Individual login"}
                  </span>
                )}
              {loading && (
                <span
                  className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full animate-pulse"
                  style={{ background: "var(--b-yellow)" }}
                />
              )}
            </button>
          )}
        </div>

        {/* Right actions: return/update saved tab, copy, computer width, split/expand, open outside, more, close */}
        <div className="flex items-center gap-0.5">
          {awayFromSaved && savedUrl && sidebarItem && (
            <>
              <BarButton
                icon="undo"
                label={`Return to ${hostLabelOf(savedUrl)}`}
                onClick={() => {
                  movePage(pageId, { to: { url: savedUrl } });
                  updateTabMeta(tab.id, {
                    url: savedUrl,
                    title: sidebarItem.title || hostLabelOf(savedUrl),
                  });
                }}
              />
              <BarButton
                icon="pin"
                label="Update saved tab location"
                onClick={() => {
                  const full = {
                    ...sidebarItem,
                    title: sidebarItem.title || displayTitle,
                    position: sidebarItem.position ?? 0,
                    hidden: sidebarItem.hidden ?? false,
                  };
                  changeSidebar([{ item: full, patch: { url: currentUrl } }]);
                  toast.message(
                    `Updated saved location to ${hostLabelOf(currentUrl)}`,
                  );
                }}
              />
            </>
          )}
          <BarButton
            icon="copy"
            label="Copy link"
            onClick={() => void copyLink()}
          />
          {hasBrowser !== false && (
            <BarButton
              icon="zoomOut"
              label="Computer width"
              isOn={isWide}
              disabled={!page}
              onClick={() => setWide(pageId, !isWide)}
            />
          )}
          <BarButton
            icon={isSplit ? "expand" : "panelRight"}
            label={isSplit ? "Expand to full view" : "Split screen beside HQ"}
            isOn={isSplit}
            onClick={toggleSplit}
          />
          <BarButton
            icon="external"
            label={OPEN_OUTSIDE}
            disabled={!currentUrl}
            onClick={() => currentUrl && void openExternalUrl(currentUrl)}
          />
          {hasBrowser !== false && <MoreMenu />}
          <BarButton icon="x" label="Close tab" onClick={closeBrowser} />
        </div>

        {isWrong && (
          <div id={wrongId} className="basis-full px-1">
            <ErrorText>That is not an address</ErrorText>
          </div>
        )}
      </div>

      {/* Viewport */}
      {hasBrowser === false ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-8 text-center gap-3">
          <AppLogo
            appId={tab.appId}
            name={displayTitle}
            url={currentUrl}
            size={40}
          />
          <div className="space-y-1 max-w-sm">
            <div
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              {displayTitle}
            </div>
            <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              Embedded web tabs require the macOS Bolster HQ desktop app.
            </p>
          </div>
          <button
            type="button"
            className="b-btn b-btn-bolster text-xs"
            onClick={() => void openExternalUrl(currentUrl)}
          >
            <FaIcon name="external" className="w-3.5 h-3.5" />
            {OPEN_OUTSIDE}
          </button>
        </div>
      ) : (
        <PageView id={pageId} />
      )}
    </div>
  );
}

function BarButton({
  icon,
  label,
  isOn,
  disabled,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  isOn?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={isOn}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "b-icon-btn b-hover-btn disabled:opacity-35 disabled:pointer-events-none",
        isOn && "b-btn-selected",
      )}
      style={isOn ? undefined : { color: "var(--b-pitch-600)" }}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5" />
    </button>
  );
}
