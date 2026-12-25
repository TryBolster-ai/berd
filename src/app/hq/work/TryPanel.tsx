import { useEffect, useRef } from "react";
import { Muted } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { SidePanel } from "./SidePanel";
import type { TryingOut } from "./useTryout";

/** What trying it out is doing. What the project prints stays in sight, because that is
    where it says what it works with, such as real data or an empty copy, and why it
    stopped. */
export function TryPanel({
  trying: { tryout, error, start, stop },
  isLookedAt,
  onClose,
}: {
  trying: TryingOut;
  /** The person saw the files that run by themselves. One of them says how it is tried. */
  isLookedAt: boolean;
  onClose: () => void;
}) {
  return (
    <SidePanel title="Try it" onClose={onClose}>
      <div className="space-y-3">
        <ErrorText>{error}</ErrorText>
        {tryout?.state === "starting" && (
          <BusyLine>It starts. The first time can take a few minutes</BusyLine>
        )}
        {tryout?.state === "running" && (
          <p className="text-sm">
            It runs on this computer, at{" "}
            <span className="font-medium">{tryout.url}</span>
          </p>
        )}
        {tryout?.state === "stopped" && (
          <p className="text-sm">
            It stopped by itself. What it printed last says why.
          </p>
        )}
        {!tryout && !error && <Muted>It does not run</Muted>}
        <div className="flex gap-2">
          {tryout?.state === "running" && (
            <Button kind="main" icon="external" onClick={() => void start()}>
              Open it
            </Button>
          )}
          {(!tryout || tryout.state === "stopped") && (
            <Button
              kind="main"
              icon="play"
              disabled={!isLookedAt}
              onClick={() => void start()}
            >
              {tryout || error ? "Try again" : "Start"}
            </Button>
          )}
          {tryout && tryout.state !== "stopped" && (
            <Button icon="stop" onClick={() => void stop()}>
              Stop
            </Button>
          )}
        </div>
        {tryout?.log && <Log text={tryout.log} />}
      </div>
    </SidePanel>
  );
}

/** Stays at its end while more is printed. */
function Log({ text }: { text: string }) {
  const box = useRef<HTMLPreElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: with every new line
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={box}
      className="max-h-[60vh] overflow-auto b-scroll rounded-(--b-radius-control) p-3 text-xs leading-5 whitespace-pre-wrap break-words"
      style={{
        background: "var(--b-page)",
        border: "1px solid var(--b-line-card)",
        fontFamily: "var(--b-font-mono)",
      }}
    >
      {text}
    </pre>
  );
}
