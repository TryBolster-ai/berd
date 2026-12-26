import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HqServerError } from "@/features/bolster-hq/platform/bridge";
import {
  change,
  detail,
} from "@/features/bolster-hq/products/__tests__/examples";
import type { Change } from "@/features/bolster-hq/products/types";
import { useProducts } from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { cleanUp } from "../cleanUp";
import { keepWork, type LocalWork, useLocalWork, workOn } from "../localWork";
import { showTab, sideOf } from "../side/side";
import { fileTab } from "../side/tabs";
import { HQ_MANAGED_REPO } from "../workFolder";

const {
  done,
  server,
  stopSession,
  stopTryout,
  removeWorktree,
  hqRemoveWorkspace,
  archiveSession,
  pathExists,
} = vi.hoisted(() => {
  const done: string[] = [];
  const step = (name: string) =>
    vi.fn(async (..._args: unknown[]) => void done.push(name));
  return {
    done,
    server: { codeStep: step("still mine?"), stop: step("stop") },
    stopSession: step("agent"),
    stopTryout: step("tryout"),
    removeWorktree: step("folder"),
    hqRemoveWorkspace: step("hq-folder"),
    archiveSession: step("conversation"),
    pathExists: vi.fn(async (_path: string) => true),
  };
});
vi.mock("sonner", () => ({ toast: { message: vi.fn() } }));
vi.mock("@/features/bolster-hq/products/useProducts", async (original) => ({
  ...(await original<object>()),
  productApi: server,
}));
vi.mock("@/shared/api/git", () => ({
  removeWorktree,
  getGitState: async () => ({ worktrees: knownFolders }),
  repairWorktree: async () => {
    throw "error: unable to locate repository; .git file broken";
  },
}));
vi.mock("@/shared/api/hqWorkspace", () => ({ hqRemoveWorkspace }));
vi.mock("@/shared/api/system", () => ({ pathExists }));
vi.mock("@/shared/api/tryout", () => ({ stopTryout }));
vi.mock("@/features/chat/lib/stopSession", () => ({ stopSession }));
vi.mock("@/features/chat/stores/chatSessionStore", () => ({
  useChatSessionStore: { getState: () => ({ archiveSession }) },
}));
vi.mock("../startWork", () => ({
  stopShowing: vi.fn(),
  whenPrepared: vi.fn(async () => void done.push("ready")),
}));

/** The folders that the person's copy of the repo knows. */
let knownFolders: { path: string }[] = [];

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

/** How HQ shows the change. */
const inHq = (over: Partial<Change>) =>
  useProducts.setState({
    details: {
      boats: detail({
        changes: [
          change({
            status: "coding",
            coder: { personId: "ada", harness: "claude-acp" },
            ...over,
          }),
        ],
      }),
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
  done.length = 0;
  pathExists.mockResolvedValue(true);
  knownFolders = [{ path: work.repoFolder }, { path: work.folder }];
  useBolsterHqStore.setState({ currentUserId: "ada" });
  useLocalWork.setState({ repoFolders: {}, work: {} });
  keepWork("c1", work);
  inHq({ status: "live" });
});

it("ends what runs in the folder before it takes the folder away", async () => {
  await cleanUp("c1");
  expect(done).toEqual(["ready", "agent", "tryout", "folder", "conversation"]);
  expect(removeWorktree).toHaveBeenCalledWith(
    "/repos/app",
    "/repos/app-worktrees/tide",
    true,
  );
  expect(workOn("c1")).toBeUndefined();
});

it("removes built-in HQ workspaces directly without calling local git", async () => {
  keepWork("c1", {
    ...work,
    repoFolder: HQ_MANAGED_REPO,
    folder: "/hq-workspaces/c1/work",
  });
  await cleanUp("c1");
  expect(removeWorktree).not.toHaveBeenCalled();
  expect(hqRemoveWorkspace).toHaveBeenCalledWith(
    "c1",
    "/hq-workspaces/c1/work",
  );
  expect(done).toEqual([
    "ready",
    "agent",
    "tryout",
    "hq-folder",
    "conversation",
  ]);
  expect(workOn("c1")).toBeUndefined();
});

it("forgets what was open beside its conversation, and not for another change", async () => {
  const notes = fileTab(`${work.folder}/notes.md`);
  showTab("c1", notes);
  showTab("c2", notes);
  await cleanUp("c1");
  expect(sideOf("c1")).toMatchObject({ isOpen: false, opened: [] });
  expect(sideOf("c2").opened).toEqual([notes]);
});

it("still knows the folder when it could not be taken away", async () => {
  removeWorktree.mockRejectedValueOnce("Another program has it open");
  await expect(cleanUp("c1")).rejects.toThrow("Another program has it open");
  expect(workOn("c1")).toEqual(work);
  expect(archiveSession).not.toHaveBeenCalled();
});

it("is done with a folder that is gone and that Git has forgotten", async () => {
  removeWorktree.mockRejectedValueOnce("fatal: it is not a working tree");
  pathExists.mockImplementation(async (path) => path !== work.folder);
  await cleanUp("c1");
  expect(workOn("c1")).toBeUndefined();
  expect(toast.message).not.toHaveBeenCalled();
});

it("forgets work that got no folder yet", async () => {
  keepWork("c1", { ...work, folder: "", sessionId: "" });
  await cleanUp("c1");
  expect(done).toEqual(["ready"]);
  expect(workOn("c1")).toBeUndefined();
});

it("forgets a change whose copy of the repo is gone, and says which folder is left", async () => {
  pathExists.mockImplementation(async (path) => path === work.folder);
  await cleanUp("c1");
  expect(removeWorktree).not.toHaveBeenCalled();
  expect(workOn("c1")).toBeUndefined();
  expect(toast.message).toHaveBeenCalledExactlyOnceWith(
    "Its folder is still on this computer",
    expect.objectContaining({
      description: expect.stringContaining(work.folder),
    }),
  );
});

it("does the same when that copy was deleted, and cloned again in its place", async () => {
  knownFolders = [{ path: work.repoFolder }];
  await cleanUp("c1");
  expect(removeWorktree).not.toHaveBeenCalled();
  expect(workOn("c1")).toBeUndefined();
  expect(toast.message).toHaveBeenCalledOnce();
});

describe("a change that is still coded here", () => {
  beforeEach(() => inHq({}));

  it("is stopped first, so that nobody waits for this computer", async () => {
    await cleanUp("c1");
    expect(done.slice(0, 4)).toEqual(["ready", "still mine?", "stop", "agent"]);
    expect(server.codeStep).toHaveBeenCalledWith("c1", {
      claim: "mine",
      text: "Stopped for now",
    });
    expect(server.stop).toHaveBeenCalledWith(
      expect.objectContaining({ id: "c1" }),
    );
    expect(workOn("c1")).toBeUndefined();
  });

  it("stays as it is when the server cannot be reached", async () => {
    server.stop.mockRejectedValueOnce(new Error("No connection"));
    await expect(cleanUp("c1")).rejects.toThrow("No connection");
    expect(done).toEqual(["ready", "still mine?"]);
    expect(workOn("c1")).toEqual(work);
  });

  it("stays as it is when nobody is signed in any more", async () => {
    server.codeStep.mockRejectedValueOnce(
      new HqServerError("Sign in again", 401),
    );
    await expect(cleanUp("c1")).rejects.toThrow("Sign in again");
    expect(done).toEqual(["ready"]);
    expect(workOn("c1")).toEqual(work);
  });

  it("is not stopped for another computer that has it by now", async () => {
    server.codeStep.mockRejectedValueOnce(
      new HqServerError("You went on elsewhere", 409, "taken_over"),
    );
    await cleanUp("c1");
    expect(server.stop).not.toHaveBeenCalled();
    expect(workOn("c1")).toBeUndefined();
  });
});

it.each<[string, Partial<Change>]>([
  ["was sent", { status: "ready" }],
  ["somebody else has", { coder: { personId: "cole", harness: "codex-acp" } }],
])("leaves a change alone that %s", async (_what, over) => {
  inHq(over);
  await cleanUp("c1");
  expect(server.codeStep).not.toHaveBeenCalled();
  expect(server.stop).not.toHaveBeenCalled();
  expect(workOn("c1")).toBeUndefined();
});
