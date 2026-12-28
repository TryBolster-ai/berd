import { beforeEach, describe, expect, it, vi } from "vitest";
import { change } from "@/features/bolster-hq/products/__tests__/examples";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { useLocalWork } from "../localWork";
import {
  clearPullNotice,
  conflictPrompt,
  pullLatestFromBase,
  pullSummaryText,
  usePulling,
} from "../pullLatest";
import { HQ_MANAGED_REPO } from "../workFolder";

const { pullBaseBranch, hqPullLatestWorkspace } = vi.hoisted(() => ({
  pullBaseBranch: vi.fn(),
  hqPullLatestWorkspace: vi.fn(),
}));

vi.mock("@/shared/api/git", async (original) => ({
  ...(await original<object>()),
  pullBaseBranch,
}));
vi.mock("@/shared/api/hqWorkspace", async (original) => ({
  ...(await original<object>()),
  hqPullLatestWorkspace,
}));
vi.mock("@/features/bolster-hq/platform/bridge", async (original) => ({
  ...(await original<object>()),
  getStoredAuthToken: () => "tok-123",
  resolveControlPlaneBaseUrl: () => "https://hq.example.test",
}));

beforeEach(() => {
  vi.clearAllMocks();
  usePulling.setState({}, true);
  useLocalWork.setState({ work: {} });
  useChatStore.setState({ sessionStateById: {} });
  useBolsterHqStore.setState({ controlPlaneUrl: "https://hq.example.test" });
});

describe("pullLatestFromBase", () => {
  it("pulls latest base branch for a managed HQ workspace and records summary", async () => {
    useLocalWork.setState({
      work: {
        c1: {
          productId: "boats",
          claim: "mine",
          repo: "harbour/app",
          repoFolder: HQ_MANAGED_REPO,
          folder: "/hq-workspaces/c1/work",
          branch: "hq/boats/tide",
          sessionId: "s1",
          harness: "claude-acp",
        },
      },
    });
    hqPullLatestWorkspace.mockImplementationOnce(async (params, onProgress) => {
      onProgress?.("Merging latest main…");
      expect(params).toEqual({
        changeId: "c1",
        path: "/hq-workspaces/c1/work",
        serverUrl: "https://hq.example.test",
        authToken: "tok-123",
      });
      return {
        updated: true,
        previousBaseSha: "aaa111",
        baseSha: "bbb222",
        updatedFiles: 2,
        mergedFiles: 1,
        conflicts: [],
      };
    });

    const outcome = await pullLatestFromBase(change({ id: "c1" }), "main");
    expect(outcome).toEqual({
      updated: true,
      baseBranch: "main",
      baseSha: "bbb222",
      updatedFiles: 2,
      mergedFiles: 1,
      conflicts: [],
    });
    expect(usePulling.getState().c1).toEqual({
      busy: false,
      detail: undefined,
      result: outcome,
      failure: undefined,
    });
    expect(outcome).not.toBeNull();
    if (!outcome) return;
    expect(pullSummaryText(outcome)).toBe(
      "Pulled latest from main (2 files updated, 1 file merged).",
    );

    clearPullNotice("c1");
    expect(usePulling.getState().c1).toBeUndefined();
  });

  it("pulls latest base branch for a legacy local Git worktree", async () => {
    useLocalWork.setState({
      work: {
        c1: {
          productId: "boats",
          claim: "mine",
          repo: "harbour/app",
          repoFolder: "/Users/ada/repos/app",
          folder: "/Users/ada/repos/app-worktrees/tide",
          branch: "hq/boats/tide",
          sessionId: "s1",
          harness: "claude-acp",
        },
      },
    });
    pullBaseBranch.mockResolvedValueOnce({
      updated: false,
      baseSha: "aaa111",
      conflicts: [],
    });

    const outcome = await pullLatestFromBase(change({ id: "c1" }), "main");
    expect(pullBaseBranch).toHaveBeenCalledWith(
      "/Users/ada/repos/app-worktrees/tide",
      "main",
    );
    expect(outcome).not.toBeNull();
    if (!outcome) return;
    expect(outcome.updated).toBe(false);
    expect(pullSummaryText(outcome)).toBe("Already up to date with main.");
  });

  it("refuses to pull while the agent is actively running", async () => {
    useLocalWork.setState({
      work: {
        c1: {
          productId: "boats",
          claim: "mine",
          repo: "harbour/app",
          repoFolder: HQ_MANAGED_REPO,
          folder: "/hq-workspaces/c1/work",
          branch: "hq/boats/tide",
          sessionId: "s1",
          harness: "claude-acp",
        },
      },
    });
    useChatStore.getState().setChatState("s1", "streaming");

    const outcome = await pullLatestFromBase(change({ id: "c1" }), "main");
    expect(outcome).toBeNull();
    expect(usePulling.getState().c1?.failure).toMatch(/agent is still at it/i);
    expect(hqPullLatestWorkspace).not.toHaveBeenCalled();
  });

  it("builds a clear conflict resolution prompt", () => {
    const prompt = conflictPrompt("main", ["src/a.ts", "src/b.ts"]);
    expect(prompt).toContain(
      "Resolve the merge conflicts from pulling latest main",
    );
    expect(prompt).toContain("- src/a.ts");
    expect(prompt).toContain("- src/b.ts");
  });
});
