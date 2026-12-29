import { useMemo, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { isTauriRuntime, openExternalUrl } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { useGovernanceStore } from "../store/useGovernanceStore";
import { Badge, Btn, Choose, Input } from "../ui";
import {
  AgentCoBrowseBanner,
  CoBrowseCursorOverlay,
} from "./AgentCoBrowseOverlay";
import { WorkspaceBrowserStage } from "./WorkspaceBrowserStage";

/**
 * Shared co-browsing modal that integrates with HQ's single `BrowserSessionBroker`
 * and `PageView` stack so either a central runner or any workspace agent can drive
 * a live browser session with instant human Pause / Take over / Hand back.
 */
export function BrowserCoBrowseModal() {
  const pageId = useGovernanceStore((s) => s.browserModalPageId);
  const openBrowserModal = useGovernanceStore((s) => s.openBrowserModal);
  const session = useGovernanceStore((s) =>
    pageId ? s.browserSessions[pageId] : undefined,
  );
  const attachBrowserSession = useGovernanceStore(
    (s) => s.attachBrowserSession,
  );
  const agents = useBolsterHqStore((s) => s.agents);
  const browserUrl = useBolsterHqStore((s) => s.browserUrl);
  const setBrowserUrl = useBolsterHqStore((s) => s.setBrowserUrl);

  const [driverId, setDriverId] = useState<string>("central");
  const [urlDraft, setUrlDraft] = useState<string>(
    session?.url || browserUrl || "https://staging.bolster.app/checkout",
  );

  const driverOptions = useMemo(
    () => [
      {
        value: "central",
        label: "Central HQ runner",
        description: "Workspace-wide managed browser automation process",
        icon: "globe" as const,
      },
      ...agents.map((a) => ({
        value: a.id,
        label: `${a.handle} · ${a.name}`,
        description: a.task || a.harness,
        icon: "sparkles" as const,
      })),
    ],
    [agents],
  );

  if (!pageId) return null;

  const currentUrl =
    session?.url || urlDraft || browserUrl || "http://localhost:1520/";
  const selectedAgent = agents.find((a) => a.id === driverId);

  const handleAttach = async () => {
    const cleanUrl = urlDraft.trim() || currentUrl;
    setBrowserUrl(cleanUrl);
    await attachBrowserSession({
      pageId,
      actorId: selectedAgent ? selectedAgent.id : "hq-central",
      actorLabel: selectedAgent ? selectedAgent.handle : "Central runner",
      source: selectedAgent ? "agent" : "central",
      url: cleanUrl,
      step: selectedAgent
        ? `Inspecting ${cleanUrl}`
        : `Running shared check on ${cleanUrl}`,
    });
  };

  return (
    <HqDialog
      title="Shared co-browsing session"
      wide
      onClose={() => openBrowserModal(null)}
      footer={
        <>
          <Btn
            severity="tertiary-borderless"
            onClick={() => openBrowserModal(null)}
          >
            Close
          </Btn>
          <Btn
            severity="secondary"
            onClick={() => void openExternalUrl(currentUrl)}
          >
            <FaIcon name="external" className="w-3.5 h-3.5" />
            Open outside
          </Btn>
          <Btn severity="info" action={handleAttach}>
            <FaIcon name="play" className="w-3.5 h-3.5" />
            {session ? "Switch driver" : "Attach driver"}
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        {/* Driver selector + URL bar */}
        <div className="grid grid-cols-1 sm:grid-cols-[240px_minmax(0,1fr)] gap-2.5 items-end">
          <Choose
            label="Browser driver"
            options={driverOptions}
            value={driverId}
            onChange={(val) => setDriverId(val ?? "central")}
          />
          <div className="space-y-1">
            <label
              htmlFor="cobrowse-url"
              className="block text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Target URL
            </label>
            <Input
              id="cobrowse-url"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder="https://staging.bolster.app/checkout"
            />
          </div>
        </div>

        {/* Shared co-browsing surface (same PageView host on desktop, live stage on web) */}
        <div
          className="rounded-(--b-radius-card) overflow-hidden flex flex-col"
          style={{
            border:
              session && session.control === "agent" && !session.paused
                ? "1.5px solid var(--b-blueprint)"
                : "1px solid var(--b-line-card)",
            background: "var(--b-white)",
            height: 440,
          }}
        >
          <AgentCoBrowseBanner pageId={pageId} />

          <div className="relative flex-1 min-h-0 flex flex-col">
            {isTauriRuntime() ? (
              <WorkspaceBrowserStage
                tab={{
                  id: pageId,
                  title: session?.actorLabel
                    ? `${session.actorLabel} · Browser`
                    : "Co-browse",
                  url: currentUrl,
                }}
                isSplit={false}
              />
            ) : (
              <div
                className="flex-1 flex flex-col p-5 gap-4 overflow-y-auto"
                style={{ background: "var(--b-page)" }}
              >
                <div
                  className="flex items-center gap-2 px-3 py-1.5 rounded-(--b-radius-control) text-xs"
                  style={{
                    background: "var(--b-white)",
                    border: "1px solid var(--b-line-card)",
                    fontFamily: "var(--b-font-mono)",
                    color: "var(--b-pitch-700)",
                  }}
                >
                  <FaIcon
                    name="lock"
                    className="w-3 h-3 shrink-0"
                    style={{ color: "var(--b-pitch-500)" }}
                  />
                  <span className="truncate">{currentUrl}</span>
                </div>

                <div
                  className="flex-1 rounded-(--b-radius-card) p-5 space-y-3"
                  style={{
                    background: "var(--b-white)",
                    border: "1px solid var(--b-line-card)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className="text-sm font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      Live shared browser viewport
                    </div>
                    <Badge
                      tone={
                        session?.control === "human"
                          ? "success"
                          : session
                            ? "info"
                            : "plain"
                      }
                    >
                      {session
                        ? session.control === "human"
                          ? "Human control"
                          : session.paused
                            ? "Paused"
                            : "Agent driving"
                        : "Idle"}
                    </Badge>
                  </div>
                  <p
                    className="text-xs leading-relaxed"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    This modal uses the same central{" "}
                    <code className="font-mono">BrowserSessionBroker</code>{" "}
                    lease and <code className="font-mono">PageView</code>{" "}
                    co-browsing layer as split tabs, coding previews, and
                    browser QA. On macOS desktop, the native WKWebView mounts
                    directly inside this frame with isolated cookies and instant
                    human takeover.
                  </p>
                  {session && (
                    <div
                      className="p-3 rounded-(--b-radius-control) text-xs space-y-1"
                      style={{ background: "var(--b-cement-100)" }}
                    >
                      <div
                        className="font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        Current step: {session.step}
                      </div>
                      <div style={{ color: "var(--b-pitch-500)" }}>
                        Lease ID: {session.pageId} · Driver:{" "}
                        {session.actorLabel} ({session.source})
                      </div>
                    </div>
                  )}
                </div>

                <CoBrowseCursorOverlay session={session} />
              </div>
            )}
          </div>
        </div>
      </div>
    </HqDialog>
  );
}
