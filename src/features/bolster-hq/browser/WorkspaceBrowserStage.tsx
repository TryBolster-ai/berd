import { lazy } from "react";
import { AppLogo } from "../apps/AppLogo";
import { FaIcon } from "../components/FaIcon";
import { OpensLater } from "../components/OpensLater";
import { loadTwice } from "../lib/loadTwice";
import { isTauriRuntime, openExternalUrl } from "../platform/bridge";
import { useGovernanceStore } from "../store/useGovernanceStore";
import {
  AgentCoBrowseBanner,
  CoBrowseCursorOverlay,
} from "./AgentCoBrowseOverlay";
import {
  useWorkspaceBrowser,
  type WorkspaceBrowserTab,
} from "./useWorkspaceBrowser";

// Native WKWebView browser pane lives under `src/app/hq/browser` and is only
// loaded in the desktop app, keeping the web bundle free of desktop-only code.
const NativeWorkspaceBrowserPane = lazy(() =>
  loadTwice(() => import("@/app/hq/browser/WorkspaceBrowserPane")),
);

/** Renders the active workspace web tab in either full stage or split screen.
    In the desktop app this mounts a native WKWebView (`NativeWorkspaceBrowserPane`);
    in a regular web browser it shows a clean launch card. */
export function WorkspaceBrowserStage({
  tab,
  isSplit,
}: {
  tab: WorkspaceBrowserTab;
  isSplit: boolean;
}) {
  if (isTauriRuntime()) {
    return (
      <div className="h-full w-full min-h-0 min-w-0 flex flex-col">
        <OpensLater>
          <NativeWorkspaceBrowserPane tab={tab} isSplit={isSplit} />
        </OpensLater>
      </div>
    );
  }
  return <WebFallbackPane tab={tab} isSplit={isSplit} />;
}

function WebFallbackPane({
  tab,
  isSplit,
}: {
  tab: WorkspaceBrowserTab;
  isSplit: boolean;
}) {
  const toggleSplit = useWorkspaceBrowser((s) => s.toggleSplit);
  const closeBrowser = useWorkspaceBrowser((s) => s.closeBrowser);
  const session = useGovernanceStore((s) => s.browserSessions[tab.id]);
  const attachBrowserSession = useGovernanceStore(
    (s) => s.attachBrowserSession,
  );
  const openBrowserModal = useGovernanceStore((s) => s.openBrowserModal);
  return (
    <div
      className="flex h-full w-full min-h-0 min-w-0 flex-col"
      style={{ background: "var(--b-page)" }}
    >
      <div
        className="shrink-0 flex items-center justify-between gap-2 px-3 py-2"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <AppLogo appId={tab.appId} name={tab.title} url={tab.url} size={18} />
          <span
            className="truncate text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            {tab.title}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Co-browse in modal"
            title="Attach an agent or open in shared co-browse modal"
            onClick={() => {
              void attachBrowserSession({
                pageId: tab.id,
                actorId: "qa",
                actorLabel: "@qa",
                source: "agent",
                url: tab.url,
                step: `Inspecting ${tab.title}`,
              });
              openBrowserModal(tab.id);
            }}
            className="b-icon-btn b-hover-btn"
            style={{ color: "var(--b-blueprint)" }}
          >
            <FaIcon name="cursor" className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label={isSplit ? "Expand to full view" : "Split screen"}
            title={isSplit ? "Expand to full view" : "Split screen"}
            onClick={toggleSplit}
            className="b-icon-btn b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon
              name={isSplit ? "expand" : "panelRight"}
              className="w-3.5 h-3.5"
            />
          </button>
          <button
            type="button"
            aria-label="Close tab"
            title="Close tab"
            onClick={closeBrowser}
            className="b-icon-btn b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="x" className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <AgentCoBrowseBanner pageId={tab.id} compact={isSplit} />
      <div className="relative flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
        <CoBrowseCursorOverlay session={session} />
        <AppLogo appId={tab.appId} name={tab.title} url={tab.url} size={44} />
        <div className="space-y-1 max-w-sm">
          <div
            className="text-base font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            {tab.title}
          </div>
          <p
            className="text-xs break-all"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {tab.url}
          </p>
          <p className="text-xs pt-1" style={{ color: "var(--b-pitch-500)" }}>
            Websites open inline inside the Bolster HQ desktop app.
          </p>
        </div>
        <button
          type="button"
          className="b-btn b-btn-bolster text-xs"
          onClick={() => void openExternalUrl(tab.url)}
        >
          <FaIcon name="external" className="w-3.5 h-3.5" />
          Open in new tab
        </button>
      </div>
    </div>
  );
}
