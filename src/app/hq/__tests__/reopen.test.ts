import { beforeEach, expect, it, vi } from "vitest";
import { change } from "@/features/bolster-hq/products/__tests__/examples";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { type LocalWork, useLocalWork, workOn } from "../localWork";
import { reopen, startWork } from "../startWork";

/* With the real opening of a chat, because that is what moves one to another folder. */

const { gone, prepare, send } = vi.hoisted(() => ({
  gone: new Set<string>(),
  prepare: vi.fn(),
  send: vi.fn(),
}));
const folder = "/repos/app-worktrees/tide";
const branch = "hq/boats/tide";
vi.mock("@/features/bolster-hq/products/useProducts", () => ({
  productApi: {
    codeChange: async () => ({
      changeId: "c1",
      claim: "mine",
      repo: "harbour/app",
      baseBranch: "main",
      branch: "hq/boats/tide",
      isPushed: false,
      brief: "What HQ tells the agent",
    }),
  },
}));
vi.mock("@/shared/api/git", () => ({
  fetchRepo: async () => {},
  getGitState: async () => ({
    worktrees: [],
    localBranches: ["hq/boats/tide"],
  }),
  createWorktree: async () => {
    gone.clear();
    return { path: "/repos/app-worktrees/tide", branch: "hq/boats/tide" };
  },
  getChangesSince: async () => [],
}));
vi.mock("@/shared/api/system", async (original) => ({
  ...(await original<object>()),
  pathExists: async (path: string) => !gone.has(path),
  ensureDirectory: async () => {},
}));
vi.mock("@/shared/api/pathResolver", () => ({
  resolvePath: async ({ parts }: { parts: string[] }) => ({
    path: parts.join("/").replace("~", "/home/ada"),
  }),
  checkDirectoriesExist: async (paths: string[]) =>
    paths.filter((path) => gone.has(path)),
}));
vi.mock("@/shared/api/acp", async (original) => ({
  ...(await original<object>()),
  acpLoadSession: vi.fn(),
  acpPrepareSession: prepare,
}));
vi.mock("@/app/lib/chatRuntimeStartup", () => ({
  runChatRuntimeStartup: async () => {},
}));
vi.mock("@/features/chat/lib/permissionMode", async (original) => ({
  ...(await original<object>()),
  setPermissionMode: async () => {},
}));
vi.mock("@/features/chat/lib/backgroundSend", () => ({
  sendPromptInBackground: send,
}));

const messages = () =>
  JSON.stringify(useChatStore.getState().messagesBySession.s1);
const workingDir = () =>
  useChatSessionStore.getState().getSession("s1")?.workingDir;

beforeEach(() => {
  gone.clear();
  prepare.mockReset().mockResolvedValue(undefined);
  send.mockReset().mockImplementation(async (...args: unknown[]) => {
    (args[7] as () => void)();
  });
  useLocalWork.setState({
    work: {
      c1: {
        productId: "boats",
        claim: "mine",
        repo: "harbour/app",
        repoFolder: "/repos/app",
        folder,
        branch,
        sessionId: "s1",
        harness: "claude-acp",
      },
    },
  });
  useChatStore.setState({
    messagesBySession: {
      s1: [
        {
          id: "m1",
          role: "user",
          created: 1,
          content: [{ type: "text", text: "Show the tide" }],
        },
      ],
    },
  } as never);
  useChatSessionStore.setState({
    sessions: [
      {
        id: "s1",
        title: "Show the tide",
        workingDir: folder,
        executionTarget: {
          harnessId: "claude-acp",
          modelProviderId: "claude-acp",
          modelId: "opus",
        },
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
        messageCount: 1,
      },
    ],
  } as never);
});

it("works in the folder that was made again, and not where the chat went without it", async () => {
  gone.add(folder);
  await reopen(workOn("c1") as LocalWork);
  expect(workingDir()).not.toBe(folder);
  expect(messages()).toContain("no longer exists");

  const { prepared } = await startWork({
    productId: "boats",
    change: change({ id: "c1" }),
    repo: { id: "r1", repo: "harbour/app" },
    repoFolder: "/repos/app",
    how: { harness: "claude-acp", mode: "edits" },
    words: "Go on",
  });
  expect(await prepared).toBe(true);
  expect(workingDir()).toBe(folder);
  expect(JSON.stringify(prepare.mock.lastCall)).toContain(folder);
  expect(messages()).not.toContain("no longer exists");
  expect(send).toHaveBeenCalledOnce();
});
