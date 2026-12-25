import { Component, lazy, type ReactNode, Suspense } from "react";
import { reportRendererError } from "@/app/lib/rendererDiagnostics";
import { loadTwice } from "@/features/bolster-hq/lib/loadTwice";
import { isTauriRuntime } from "@/features/bolster-hq/platform/bridge";
import {
  type AgentStart,
  setAgentStartGuard,
} from "@/shared/api/agentStartGuard";
import { workAt } from "./localWork";

const HqCodingHost = lazy(() => loadTwice(() => import("./HqCodingHost")));

/** Has the desk look before any agent starts in a folder of HQ (mayStart.ts). Every window
    has this file, also one of classic Berd that never shows HQ, and an agent that is started
    from there reads the same folder. For any other folder nothing is loaded and nothing
    waits. When the look cannot be loaded, no agent starts in a folder of HQ. */
export async function lookBeforeAgentStarts(start: AgentStart) {
  if (!(await workAt(start))) return;
  const { mayStart } = await loadTwice(() => import("./mayStart"));
  await mayStart(start);
}
if (isTauriRuntime()) setAgentStartGuard(lookBeforeAgentStarts);

/** Brings `HqCodingHost` once HQ is on screen, so that HQ does not wait for it. When that
    fails, coding still works and only the calls from it are missing. That is no reason to
    take HQ off the screen, so it is only written down. */
export function LazyCodingHost() {
  if (!isTauriRuntime()) return null;
  return (
    <Quietly>
      <Suspense fallback={null}>
        <HqCodingHost />
      </Suspense>
    </Quietly>
  );
}

class Quietly extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch(error: Error) {
    reportRendererError("hq_coding_host_failed", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
