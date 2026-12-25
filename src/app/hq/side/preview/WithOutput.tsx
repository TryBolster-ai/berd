import type { ReactNode } from "react";
import { PreviewOutput } from "./PreviewOutput";

/** How it goes, and below it what the app prints. */
export function WithOutput({
  log,
  actions,
  children,
}: {
  log: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div
        className="shrink-0 px-4 py-4 space-y-3"
        style={{ background: "var(--b-white)" }}
      >
        {children}
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      <PreviewOutput log={log} />
    </>
  );
}
