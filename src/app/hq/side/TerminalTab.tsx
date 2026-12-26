import { useEffect, useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { restartTerminalSession } from "@/features/terminal/lib/terminalSessionManager";
import { TerminalPanel } from "@/features/terminal/ui/TerminalPanel";

/** Session key for a change's terminal inside the side panel. Kept stable across tab
    switches so the shell and its scrollback stay alive. */
export const sideTerminalKey = (changeId: string, sessionId: string) =>
  `${sessionId || changeId}:side-terminal`;

/** Terminal for the change's folder, living as a tab in the side panel instead of below
    the conversation. */
export function TerminalTab({
  changeId,
  sessionId,
  cwd,
}: {
  changeId: string;
  sessionId: string;
  cwd: string;
}) {
  const sessionKey = sideTerminalKey(changeId, sessionId);
  const [focusRequest, setFocusRequest] = useState(0);
  useEffect(() => {
    setFocusRequest((n) => n + 1);
  }, []);

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      <div
        className="shrink-0 h-9 flex items-center gap-2 px-3"
        style={{ borderBottom: "1px solid var(--b-line-card)" }}
      >
        <span
          className="truncate font-mono text-xs flex-1 min-w-0"
          style={{ color: "var(--b-pitch-600)" }}
          title={cwd}
        >
          {cwd}
        </span>
        <button
          type="button"
          aria-label="Restart terminal"
          title="Restart terminal"
          onClick={() => restartTerminalSession(sessionKey)}
          className="b-icon-btn b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="refresh" className="w-3.5 h-3.5" />
        </button>
      </div>
      <TerminalPanel
        sessionKey={sessionKey}
        cwd={cwd}
        showHeader={false}
        focusRequest={focusRequest}
        className="flex-1 min-h-0 rounded-none border-0 bg-transparent"
      />
    </div>
  );
}
