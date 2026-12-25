import { Component, lazy, type ReactNode, Suspense } from "react";
import { reportRendererError } from "@/app/lib/rendererDiagnostics";
import { loadTwice } from "@/features/bolster-hq/lib/loadTwice";
import { isTauriRuntime } from "@/features/bolster-hq/platform/bridge";

const HqCodingHost = lazy(() => loadTwice(() => import("./HqCodingHost")));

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
