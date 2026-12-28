import { beforeEach, describe, expect, it, vi } from "vitest";
import { change } from "@/features/bolster-hq/products/__tests__/examples";
import { HqServerError } from "@/features/bolster-hq/platform/bridge";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { keepWork, type LocalWork, useLocalWork, workOn } from "../localWork";
import { isSending, sendWork, useParcels } from "../sendWork";
import { HQ_MANAGED_REPO } from "../workFolder";

const { done, server, git, hqWs, agent } = vi.hoisted(() => {
  const done: string[] = [];
  const step = (name: string) =>
    vi.fn((..._args: unknown[]): Promise<unknown> => {
      done.push(name);
      return Promise.resolve();
    });
  return {
    done,
    server: {
      codeStep: step("still mine?"),
      codeChange: step("take it"),
      sendCode: step("ask for it"),
    },
    git: {
      getChangesSince: step("look"),
      pullBaseBranch: step("pull-base"),
      sendBranch: step("push"),
    },
    hqWs: {
      hqWorkspaceChanges: step("hq-look"),
      hqPullLatestWorkspace: step("hq-pull"),
      hqCollectWorkspaceSend: step("hq-collect"),
      hqMarkWorkspaceSent: step("hq-mark"),
    },
    agent: { state: "idle" as string | null },
  };
});
vi.mock("@/features/bolster-hq/products/useProducts", () => ({
  productApi: server,
}));
vi.mock("@/shared/api/git", () => git);
vi.mock("@/shared/api/hqWorkspace", () => hqWs);
vi.mock("@/shared/api/system", () => ({ pathExists: async () => true }));
vi.mock("../agents/agentState", () => ({ agentStateOf: () => agent.state }));

const work: LocalWork = {
  productId: "boats",
  claim: "mine",
  repo: "harbour/app",
  repoFolder: "/repos/app",
  folder: "/repos/app-worktrees/tide",
  branch: "hq/boats/tide",
  sessionId: "s1",
  harness: "claude-acp",
};
const coding = change({
  status: "coding",
  coder: { personId: "ada", harness: "claude-acp" },
});
const words = { title: "Show the tide", what: "The map shows it", tryIt: "" };
const file = (path: string, patch = "@@ -0,0 +1 @@\n+tide") => ({
  path,
  added: 1,
  removed: 0,
  isDeleted: false,
  patch,
});

beforeEach(() => {
  done.length = 0;
  agent.state = "idle";
  useBolsterHqStore.setState({ currentUserId: "ada" });
  useLocalWork.setState({ work: {} });
  useParcels.setState({}, true);
  keepWork("c1", work);
  const answers = [
    [server.codeStep, "still mine?", undefined],
    [server.codeChange, "take it", { claim: "again" }],
    [server.sendCode, "ask for it", { changeId: "c1" }],
    [git.getChangesSince, "look", [file("src/map.ts")]],
    [
      git.pullBaseBranch,
      "pull-base",
      { updated: false, baseSha: "base111", conflicts: [] },
    ],
    [
      hqWs.hqPullLatestWorkspace,
      "hq-pull",
      {
        updated: false,
        previousBaseSha: "base111",
        baseSha: "base111",
        updatedFiles: 0,
        mergedFiles: 0,
        conflicts: [],
      },
    ],
    [git.sendBranch, "push", { sha: "abc" }],
  ] as const;
  for (const [fn, name, answer] of answers)
    fn.mockReset().mockImplementation(async () => {
      done.push(name);
      return answer;
    });
});

describe("sending what was coded here", () => {
  it("makes sure that it is still theirs before anything goes to GitHub", async () => {
    expect(await sendWork(coding, words, "main")).toBe(true);
    expect(done).toEqual([
      "look",
      "still mine?",
      "pull-base",
      "push",
      "ask for it",
    ]);
    expect(git.getChangesSince).toHaveBeenCalledWith(
      work.folder,
      "origin/main",
    );
    expect(git.sendBranch).toHaveBeenCalledWith(
      work.folder,
      work.branch,
      "origin/main",
      "Show the tide\n\nThe map shows it",
    );
    expect(server.sendCode).toHaveBeenCalledWith(coding, {
      claim: "mine",
      sha: "abc",
      ...words,
    });
    expect(workOn("c1")).toEqual({ ...work, sent: "abc" });
    expect(useParcels.getState()).toEqual({});
  });

  it("commits and pushes built-in HQ workspaces straight through Bolster HQ without calling local git", async () => {
    const managed: LocalWork = {
      ...work,
      repoFolder: HQ_MANAGED_REPO,
      folder: "/hq-workspaces/c1/work",
      harness: "bolster-hq",
    };
    keepWork("c1", managed);
    hqWs.hqWorkspaceChanges.mockImplementation(async () => {
      done.push("hq-look");
      return [file("src/map.ts")];
    });
    hqWs.hqCollectWorkspaceSend.mockImplementation(async () => {
      done.push("hq-collect");
      return {
        baseSha: "base111",
        parentSha: "base111",
        files: [
          {
            path: "src/map.ts",
            action: "upsert",
            encoding: "utf8",
            content: "export const tide = 1;\n",
          },
        ],
      };
    });
    server.sendCode.mockImplementation(async () => {
      done.push("ask for it");
      return {
        changeId: "c1",
        prNumber: 7,
        prUrl: "https://github.com/harbour/app/pull/7",
        sha: "newsha999",
      };
    });

    expect(await sendWork(coding, words, "main")).toBe(true);
    expect(git.getChangesSince).not.toHaveBeenCalled();
    expect(git.sendBranch).not.toHaveBeenCalled();
    expect(done).toEqual([
      "hq-look",
      "still mine?",
      "hq-pull",
      "hq-collect",
      "ask for it",
      "hq-mark",
    ]);
    expect(server.sendCode).toHaveBeenCalledWith(coding, {
      claim: "mine",
      baseSha: "base111",
      parentSha: "base111",
      workspaceFiles: [
        {
          path: "src/map.ts",
          action: "upsert",
          encoding: "utf8",
          content: "export const tide = 1;\n",
        },
      ],
      ...words,
    });
    expect(hqWs.hqMarkWorkspaceSent).toHaveBeenCalledWith(
      "/hq-workspaces/c1/work",
      "hq/boats/tide",
      "newsha999",
    );
    expect(workOn("c1")?.sent).toBe("newsha999");
  });

  it("takes it again when it was sent before", async () => {
    const ready = { ...coding, status: "ready" as const };
    await sendWork(ready, words, "main");
    expect(done).toEqual([
      "look",
      "take it",
      "pull-base",
      "push",
      "ask for it",
    ]);
    expect(server.sendCode.mock.calls[0][1]).toMatchObject({ claim: "again" });
    expect(workOn("c1")?.claim).toBe("again");
  });

  it("never takes it from somebody else", async () => {
    const theirs = {
      ...coding,
      coder: { personId: "cole", harness: "codex-acp" },
    };
    expect(await sendWork(theirs, words, "main")).toBe(false);
    expect(done).toEqual(["look"]);
    expect(useParcels.getState().c1).toMatchObject({
      failure: expect.stringContaining("Take it over first"),
      isLost: true,
    });
  });

  it("stops before GitHub when the server cannot say that it is still theirs", async () => {
    server.codeStep.mockRejectedValue(new Error("No connection"));
    expect(await sendWork(coding, words, "main")).toBe(false);
    expect(git.sendBranch).not.toHaveBeenCalled();
    expect(useParcels.getState().c1.isLost).toBe(false);
    expect(workOn("c1")?.claim).toBe("mine");
  });

  const goesOnElsewhere = new HqServerError(
    "You went on with this change on another computer",
    409,
    "taken_over",
  );
  it.each([
    ["before it goes to GitHub", server.codeStep, 0],
    ["when the pull request is asked for", server.sendCode, 1],
  ])("gives it up when another computer has it, %s", async (_when, answer, pushes) => {
    answer.mockRejectedValue(goesOnElsewhere);
    expect(await sendWork(coding, words, "main")).toBe(false);
    expect(git.sendBranch).toHaveBeenCalledTimes(pushes);
    // Without the claim the page offers to take it back. What was typed waits for that.
    expect(workOn("c1")).toMatchObject({ claim: "", words });
    expect(useParcels.getState().c1).toMatchObject({
      failure: "You went on with this change on another computer",
      isLost: true,
    });
  });

  it.each([
    "working",
    "waiting",
  ])("refuses while the agent is %s", async (state) => {
    agent.state = state;
    expect(await sendWork(coding, words, "main")).toBe(false);
    expect(done).toEqual([]);
    expect(useParcels.getState().c1.failure).toContain("still at it");
  });

  it("sends when nothing happened in the conversation since HQ was opened", async () => {
    agent.state = null;
    expect(await sendWork(coding, words, "main")).toBe(true);
  });

  it("sends nothing when nothing is different", async () => {
    git.getChangesSince.mockResolvedValue([]);
    expect(await sendWork(coding, words, "main")).toBe(false);
    expect(useParcels.getState().c1.failure).toContain("Nothing is different");
    expect(git.sendBranch).not.toHaveBeenCalled();
  });

  it("sends no key, because the repo can be public", async () => {
    const key = ["ghp", "a1B2".repeat(9)].join("_");
    git.getChangesSince.mockResolvedValue([
      file("src/map.ts", `@@ -0,0 +1 @@\n+${key}`),
    ]);
    expect(await sendWork(coding, words, "main")).toBe(false);
    expect(useParcels.getState().c1.failure).toContain("src/map.ts");
    expect(useParcels.getState().c1.failure).not.toContain(key);
    expect(git.sendBranch).not.toHaveBeenCalled();
  });

  it("sends a file that looks like passwords only after somebody looked", async () => {
    git.getChangesSince.mockResolvedValue([file(".npmrc")]);
    expect(await sendWork(coding, words, "main")).toBe(false);
    expect(git.sendBranch).not.toHaveBeenCalled();
    expect(await sendWork(coding, words, "main", [".npmrc"])).toBe(true);
  });

  it("does it once when it is pressed twice", async () => {
    const both = [
      sendWork(coding, words, "main"),
      sendWork(coding, words, "main"),
    ];
    expect(await Promise.all(both)).toEqual([true, true]);
    expect(git.sendBranch).toHaveBeenCalledOnce();
  });

  it("says how far it is, and keeps the words when it fails", async () => {
    let arrives = (_sent: { sha: string }) => {};
    git.sendBranch.mockImplementation(
      () =>
        new Promise((resolve) => {
          arrives = resolve;
        }),
    );
    server.sendCode.mockRejectedValue(new Error("GitHub does not answer"));
    const sent = sendWork(coding, words, "main");
    await vi.waitFor(() =>
      expect(useParcels.getState().c1.step).toBe("sending"),
    );
    expect(isSending(useParcels.getState())).toBe(true);
    arrives({ sha: "abc" });
    expect(await sent).toBe(false);
    expect(isSending(useParcels.getState())).toBe(false);
    expect(useParcels.getState().c1.failure).toBe("GitHub does not answer");
    // It is on GitHub all the same.
    expect(workOn("c1")).toMatchObject({ words, sent: "abc" });
    server.sendCode.mockResolvedValue({});
    git.sendBranch.mockResolvedValue({ sha: "abc" });
    expect(await sendWork(coding, words, "main")).toBe(true);
  });

  it("does not trigger a UX review agent turn when merging now or auto-launching", async () => {
    server.sendCode.mockResolvedValue({
      changeId: "c1",
      uxReviewPrompt: "# Automated UX Review",
    });
    const onUxReviewPrompt = vi.fn();
    expect(
      await sendWork(coding, words, "main", [], "now", undefined, {
        uxTest: true,
        onUxReviewPrompt,
      }),
    ).toBe(true);
    expect(
      await sendWork(coding, words, "main", [], "whenReady", undefined, {
        uxTest: true,
        onUxReviewPrompt,
      }),
    ).toBe(true);
    expect(onUxReviewPrompt).not.toHaveBeenCalled();

    expect(
      await sendWork(coding, words, "main", [], false, undefined, {
        uxTest: true,
        onUxReviewPrompt,
      }),
    ).toBe(true);
    expect(onUxReviewPrompt).toHaveBeenCalledOnce();
  });
});
