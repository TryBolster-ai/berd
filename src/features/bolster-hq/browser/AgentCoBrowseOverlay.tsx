import { FaIcon } from "../components/FaIcon";
import {
  type BrowserDriverSession,
  useGovernanceStore,
} from "../store/useGovernanceStore";
import { Badge, Btn } from "../ui";

/**
 * Shared co-browsing control banner mounted at the top of `PageView`, split tabs,
 * and `BrowserCoBrowseModal`. Stays outside the native WKWebView rect so human
 * takeover controls are never obscured by web content.
 */
export function AgentCoBrowseBanner({
  pageId,
  compact = false,
}: {
  pageId: string;
  compact?: boolean;
}) {
  const session = useGovernanceStore((s) => s.browserSessions[pageId]);
  const controlBrowserSession = useGovernanceStore(
    (s) => s.controlBrowserSession,
  );

  if (!session) return null;

  const isHuman = session.control === "human";
  const isPaused = session.paused;

  return (
    <div
      className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs"
      style={{
        background: isHuman
          ? "var(--b-cement-100)"
          : "color-mix(in srgb, var(--b-blueprint) 10%, var(--b-white))",
        borderBottom: isHuman
          ? "1px solid var(--b-line-card)"
          : "1px solid color-mix(in srgb, var(--b-blueprint) 28%, transparent)",
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{
            background: isHuman
              ? "var(--b-success-ink)"
              : isPaused
                ? "var(--b-orange-900)"
                : "var(--b-blueprint)",
          }}
        />
        <FaIcon
          name={isHuman ? "hand" : "cursor"}
          className="w-3.5 h-3.5 shrink-0"
          style={{
            color: isHuman ? "var(--b-pitch)" : "var(--b-blueprint)",
          }}
        />
        <span
          className="font-medium truncate"
          style={{ color: "var(--b-pitch)" }}
        >
          {isHuman
            ? `You have control · ${session.actorLabel} paused`
            : isPaused
              ? `${session.actorLabel} paused`
              : `${session.actorLabel} is using this browser`}
        </span>
        {!compact && (
          <Badge tone={session.source === "central" ? "plain" : "info"}>
            {session.source === "central" ? "Central runner" : "Agent lease"}
          </Badge>
        )}
        {!compact && session.step && (
          <span
            className="truncate hidden sm:inline"
            style={{ color: "var(--b-pitch-500)" }}
          >
            · {session.step}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {isHuman ? (
          <Btn
            size="sm"
            severity="info"
            action={() => controlBrowserSession(pageId, "handback")}
          >
            Hand back to {session.actorLabel}
          </Btn>
        ) : (
          <>
            <Btn
              size="sm"
              severity="secondary"
              action={() =>
                controlBrowserSession(pageId, isPaused ? "resume" : "pause")
              }
            >
              {isPaused ? "Resume" : "Pause"}
            </Btn>
            <Btn
              size="sm"
              severity="info"
              action={() => controlBrowserSession(pageId, "takeover")}
            >
              Take over
            </Btn>
          </>
        )}
        <Btn
          size="sm"
          severity="tertiary-borderless"
          action={() => controlBrowserSession(pageId, "release")}
        >
          Disconnect
        </Btn>
      </div>
    </div>
  );
}

/**
 * Floating labeled cursor indicator rendered inside DOM-backed browser previews
 * and co-browse modals while an agent actively drives the session.
 */
export function CoBrowseCursorOverlay({
  session,
}: {
  session: BrowserDriverSession | undefined;
}) {
  if (!session || session.control !== "agent" || session.paused) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-20 transition-all duration-500 ease-out"
      style={{
        left: `${Math.max(6, Math.min(82, session.cursor.xPct))}%`,
        top: `${Math.max(10, Math.min(82, session.cursor.yPct))}%`,
      }}
    >
      <div className="flex items-start gap-1">
        <FaIcon
          name="cursor"
          className="w-4 h-4 drop-shadow"
          style={{ color: "var(--b-blueprint)" }}
        />
        <span
          className="px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap shadow-sm"
          style={{
            background: "var(--b-blueprint)",
            color: "#ffffff",
          }}
        >
          {session.cursor.label || `${session.actorLabel} · acting`}
        </span>
      </div>
    </div>
  );
}
