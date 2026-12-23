// @vitest-environment node

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  collectStaticValueImportGraph,
  SRC_ROOT,
} from "./__tests__/importGraph";

const mainSource = readFileSync(
  fileURLToPath(new URL("../main.tsx", import.meta.url)),
  "utf8",
);
const appShellPath = fileURLToPath(new URL("./AppShell.tsx", import.meta.url));

describe("main entrypoint berdctl bridge loading", () => {
  it("loads the berdctl bridge dynamically from the main-window branch only", () => {
    expect(mainSource).not.toContain(
      'import { BerdctlBridge } from "@/features/berdctl"',
    );
    expect(mainSource).toContain(
      'import("@/features/berdctl/bridge/BerdctlBridge")',
    );

    const sessionBranchStart = mainSource.indexOf("} else if (sessionId) {");
    const mainBranchStart = mainSource.indexOf("} else {", sessionBranchStart);
    expect(sessionBranchStart).toBeGreaterThan(-1);
    expect(mainBranchStart).toBeGreaterThan(sessionBranchStart);

    const sessionBranch = mainSource.slice(sessionBranchStart, mainBranchStart);
    const mainBranch = mainSource.slice(mainBranchStart);
    expect(sessionBranch).not.toContain("<OptionalBerdctlBridge />");
    expect(mainBranch).toContain("<BackgroundQueuedMessageDrain />");
    expect(mainBranch).toContain("<OptionalBerdctlBridge />");
  });

  it("mounts the background queued-message drain unconditionally", () => {
    expect(mainSource).toContain(
      'import { BackgroundQueuedMessageDrain } from "@/features/chat/ui/BackgroundQueuedMessageDrain"',
    );
    expect(mainSource).not.toContain("OptionalBackgroundQueuedMessageDrain");
  });

  it("reports a failed dynamic bridge import without boot-failing the app", () => {
    expect(mainSource).toContain(
      'console.error("Failed to load berdctl bridge:"',
    );
    expect(mainSource).toContain(
      'reportRendererError("berdctl_bridge_load_failed", error)',
    );
  });

  it("keeps AppShell's static graph away from berdctl bridge and command execution", () => {
    const graph = collectStaticValueImportGraph(appShellPath);

    for (const forbidden of [
      "features/berdctl/bridge/BerdctlBridge.tsx",
      "features/berdctl/bridge/lifecycle.ts",
      "features/berdctl/commands/registry.ts",
    ]) {
      expect(graph.has(path.join(SRC_ROOT, forbidden)), forbidden).toBe(false);
    }
  });
});
