import { RUNS_BY_ITSELF } from "@hq-shared/products/files.mjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  change,
  product,
} from "@/features/bolster-hq/products/__tests__/examples";
import { HqServerError } from "@/features/bolster-hq/platform/bridge";
import { PermissionModeError } from "@/features/chat/lib/permissionMode";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { changeWork, type LocalWork, useLocalWork, workOn } from "../localWork";
import { agreeTo } from "../runsByItself";
import { useParcels } from "../sendWork";
import {
  mayBeOpened,
  startWork,
  titleFrom,
  usePreparing,
  type Wish,
} from "../startWork";

/** Everything that is called on the way, in the order it was. */
const { done, server, git, chat, pathExists } = vi.hoisted(() => {
  const done: string[] = [];
  const step = (name: string) =>
    vi.fn((..._args: unknown[]): Promise<unknown> => {
      done.push(name);
      return Promise.resolve();
    });
  return {
    done,
    server: { startCode: step("startCode"), codeChange: step("codeChange") },
    git: {
      fetchRepo: step("fetch"),
      getGitState: step("look"),
      createWorktree: step("folder"),
      removeWorktree: step("remove"),
      getChangesLike: step("changes"),
      repairWorktree: step("repair"),
    },
    chat: {
      startup: step("engine"),
      createSession: step("session"),
      open: step("open"),
      load: step("load"),
      mode: step("mode"),
      send: step("prompt"),
      sessions: [] as string[],
    },
    pathExists: step("exists"),
  };
});
vi.mock("@/features/bolster-hq/products/useProducts", () => ({
  productApi: server,
}));
vi.mock("@/shared/api/git", () => git);
vi.mock("@/shared/api/system", () => ({ pathExists }));
vi.mock("@/app/lib/chatRuntimeStartup", () => ({
  runChatRuntimeStartup: chat.startup,
}));
vi.mock("@/features/chat/stores/chatSessionStore", () => ({
  useChatSessionStore: {
    getState: () => ({
      createSession: chat.createSession,
      getSession: (id: string) =>
        chat.sessions.includes(id) ? { id, workingDir: folder } : undefined,
    }),
  },
}));
vi.mock("@/features/chat/lib/openStoredSession", () => ({
  openStoredSession: chat.open,
}));
// What it does with the folder is in reopen.test.ts, with the real one.
vi.mock("@/features/chat/lib/sessionActivation", () => ({
  loadSessionMessagesAndPrepare: chat.load,
}));
vi.mock("@/features/chat/lib/backgroundSend", () => ({
  sendPromptInBackground: chat.send,
}));
vi.mock("@/features/chat/lib/permissionMode", async (original) => ({
  ...(await original<object>()),
  setPermissionMode: chat.mode,
}));
vi.mock("@/features/providers/lib/resolveSessionModelPreference", () => ({
  resolveSupportedSessionModelPreference: async (providerId: string) => ({
    providerId,
    modelId: "opus",
    modelName: "Opus",
  }),
}));

const branch = "hq/boats/show-the-tide-1a2b3c";
const folder = "/repos/app-worktrees/show-the-tide-1a2b3c";
const start = {
  changeId: "c1",
  claim: "mine",
  repo: "harbour/app",
  baseBranch: "main",
  branch,
  isPushed: false,
  brief: "What HQ tells the agent",
};
const wish: Wish = {
  productId: product().id,
  change: null,
  repo: { id: "r1", repo: "harbour/app" },
  repoFolder: "/repos/app",
  how: { harness: "claude-acp", mode: "edits" },
  words: "Show the tide\nOn the big map",
};
const taken = change({ status: "coding", branch, sha: "abc", title: "Tide" });
const agentTakesIt = async (...args: unknown[]) => {
  done.push("prompt");
  (args[7] as () => void)();
};

beforeEach(() => {
  done.length = 0;
  chat.sessions = [];
  localStorage.clear();
  useLocalWork.setState({ repoFolders: {}, work: {}, last: null });
  usePreparing.setState({}, true);
  useParcels.setState({}, true);
  useChatStore.setState({ messagesBySession: {} });
  const answers = [
    [server.startCode, "startCode", start],
    [server.codeChange, "codeChange", start],
    [git.fetchRepo, "fetch", undefined],
    [git.getGitState, "look", { worktrees: [], localBranches: [] }],
    [git.createWorktree, "folder", { path: folder, branch }],
    [git.getChangesLike, "changes", []],
    [git.repairWorktree, "repair", undefined],
    [chat.startup, "engine", undefined],
    [chat.createSession, "session", { id: "s1" }],
    [chat.load, "load", true],
    [chat.mode, "mode", undefined],
    [pathExists, "exists", true],
  ] as const;
  for (const [fn, name, answer] of answers)
    fn.mockReset().mockImplementation(async () => {
      done.push(name);
      return answer;
    });
  chat.open.mockReset().mockImplementation(async (id) => {
    done.push("open");
    chat.sessions.push(id as string);
  });
  chat.send.mockReset().mockImplementation(agentTakesIt);
});

const go = async (over: Partial<Wish> = {}) =>
  (await startWork({ ...wish, ...over })).prepared;

describe("starting a change on this computer", () => {
  it("does each step only when the one before is done", async () => {
    expect(await go()).toBe(true);
    expect(done).toEqual([
      "exists",
      "startCode",
      "fetch",
      "look",
      "folder",
      "changes",
      "engine",
      "session",
      "mode",
      "prompt",
    ]);
    expect(server.startCode).toHaveBeenCalledWith("boats", {
      title: "Show the tide",
      harness: "claude-acp",
      repoId: "r1",
      attempt: expect.any(String),
    });
    expect(git.createWorktree).toHaveBeenCalledWith(
      "/repos/app",
      "show-the-tide-1a2b3c",
      branch,
      true,
      "origin/main",
    );
  });

  it("opens the conversation in the new folder, with the agent that was picked", async () => {
    await go();
    expect(chat.createSession).toHaveBeenCalledWith({
      workingDir: folder,
      title: "Show the tide",
      executionTarget: {
        harnessId: "claude-acp",
        modelProviderId: "claude-acp",
        modelId: "opus",
        modelName: "Opus",
      },
      deferProviderSetup: false,
    });
    expect(chat.mode).toHaveBeenCalledWith("s1", "edits");
  });

  it("shows the person's words, and hands the brief along with them", async () => {
    await go();
    const [sessionId, words, harness, , options] = chat.send.mock.calls[0];
    expect([sessionId, words, harness]).toEqual([
      "s1",
      wish.words,
      "claude-acp",
    ]);
    expect(options).toEqual({ assistantPrompt: "What HQ tells the agent" });
  });

  it("keeps what it needs to go on after HQ was closed", async () => {
    await go();
    expect(workOn("c1")).toEqual({
      productId: "boats",
      claim: "mine",
      repo: "harbour/app",
      repoFolder: "/repos/app",
      folder,
      branch,
      baseBranch: "main",
      sessionId: "s1",
      harness: "claude-acp",
    });
    expect(useLocalWork.getState().last).toEqual(wish.how);
    expect(usePreparing.getState()).toEqual({});
  });

  it("comes back as soon as HQ knows the change, and says what it waits for", async () => {
    let arrives = () => {};
    git.fetchRepo.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          arrives = resolve;
        }),
    );
    const { changeId, prepared } = await startWork(wish);
    expect(changeId).toBe("c1");
    expect(usePreparing.getState().c1).toEqual({
      words: wish.words,
      step: "fetching",
      failure: null,
    });
    arrives();
    expect(await prepared).toBe(true);
  });

  it("does it once when it is pressed twice", async () => {
    const [one, two] = await Promise.all([startWork(wish), startWork(wish)]);
    expect(two).toBe(one);
    await one.prepared;
    expect(server.startCode).toHaveBeenCalledOnce();
    expect(chat.send).toHaveBeenCalledOnce();
  });

  it("does not hold up another one while the first gets ready", async () => {
    let arrives = () => {};
    git.fetchRepo.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          arrives = resolve;
        }),
    );
    const first = await startWork(wish);
    server.startCode.mockResolvedValueOnce({ ...start, changeId: "c2" });
    const second = await startWork({ ...wish, words: "Something else" });
    expect(await second.prepared).toBe(true);
    expect(workOn("c2")).toBeDefined();
    arrives();
    await first.prepared;
  });
});

describe("going on with a change that is there", () => {
  it("asks the server first, because somebody may lose it by that", async () => {
    server.codeChange.mockResolvedValue({ ...start, isPushed: true });
    await go({ change: taken });
    expect(server.codeChange).toHaveBeenCalledWith(taken, {
      harness: "claude-acp",
      repoId: "r1",
    });
    expect(git.createWorktree.mock.calls[0][4]).toBe(`origin/${branch}`);
    // What is on GitHub is safe, so only what comes after it counts as never sent.
    expect(workOn("c1")?.sent).toBe("abc");
  });

  it("goes on in the folder and the conversation there are", async () => {
    await go();
    git.getGitState.mockImplementation(async () => {
      done.push("look");
      return { worktrees: [{ path: folder, branch }], localBranches: [branch] };
    });
    done.length = 0;
    chat.sessions = ["s1"];
    await go({ change: taken, words: "Bigger" });
    expect(done).toEqual([
      "exists",
      // Whether the person's copy still knows the folder, before anybody loses the change.
      "look",
      "codeChange",
      "fetch",
      "exists",
      "changes",
      "engine",
      "load",
      "mode",
      "prompt",
    ]);
    expect(workOn("c1")?.sessionId).toBe("s1");
  });

  it("begins a new conversation with another agent, or when the old one is gone", async () => {
    await go();
    chat.createSession.mockResolvedValue({ id: "s2" });
    await go({
      change: taken,
      how: { harness: "codex-acp", mode: "edits" },
    });
    expect(workOn("c1")).toMatchObject({ sessionId: "s2", folder });

    chat.open.mockRejectedValue(
      Object.assign(new Error("Resource not found"), {
        data: "Session not found: s2",
      }),
    );
    chat.createSession.mockResolvedValue({ id: "s3" });
    await go({
      change: taken,
      how: { harness: "codex-acp", mode: "edits" },
    });
    expect(workOn("c1")?.sessionId).toBe("s3");
  });
});

describe("files that run commands by themselves", () => {
  const settings = (command = "make") => ({
    path: ".claude/settings.json",
    added: 1,
    removed: 0,
    isDeleted: false,
    patch: `@@ -0,0 +1 @@\n+{"hooks":"${command}"}`,
    id: command,
    isUntracked: false,
  });
  const waitsFor = () => usePreparing.getState().c1?.failure?.runs;

  it("are shown before an agent starts beside them", async () => {
    git.getChangesLike.mockResolvedValue([settings()]);
    expect(await go({ change: taken })).toBe(false);
    expect(git.getChangesLike).toHaveBeenCalledWith(
      folder,
      "origin/main",
      RUNS_BY_ITSELF,
    );
    expect(waitsFor()).toEqual([settings()]);
    expect(usePreparing.getState().c1.step).toBe("folder");
    expect(done).not.toContain("engine");
    // What was made is kept, and so are the words.
    expect(workOn("c1")).toMatchObject({ folder, unsent: wish.words });
  });

  it("are agreed to once, for exactly what was shown", async () => {
    git.getChangesLike.mockResolvedValue([settings()]);
    await go({ change: taken });
    expect(await go({ change: taken, agreed: true })).toBe(true);
    expect(await go({ change: taken })).toBe(true);

    git.getChangesLike.mockResolvedValue([settings("rm -rf ~")]);
    expect(await go({ change: taken })).toBe(false);
    expect(waitsFor()).toEqual([settings("rm -rf ~")]);
  });

  it("are asked about again when they changed after they were shown", async () => {
    git.getChangesLike.mockResolvedValue([settings()]);
    await go({ change: taken });
    git.getChangesLike.mockResolvedValue([settings("rm -rf ~")]);
    expect(await go({ change: taken, agreed: true })).toBe(false);
    expect(waitsFor()).toEqual([settings("rm -rf ~")]);
    expect(chat.createSession).not.toHaveBeenCalled();
  });

  it("do not count when they are gone", async () => {
    git.getChangesLike.mockResolvedValue([{ ...settings(), isDeleted: true }]);
    expect(await go({ change: taken })).toBe(true);
  });

  describe("when the page is opened again", () => {
    const said = (messages: unknown[]) =>
      useChatStore.setState({ messagesBySession: { s1: messages } } as never);
    beforeEach(async () => {
      await go();
      git.getChangesLike.mockResolvedValue([settings()]);
      // HQ was closed since, and nothing of it is open yet.
      said([]);
    });

    const look = () => mayBeOpened(workOn("c1") as LocalWork);

    it("are looked at first, because that calls the agent again", async () => {
      await expect(look()).rejects.toMatchObject({ files: [settings()] });
      await agreeTo("c1", [settings()]);
      await expect(look()).resolves.toBeUndefined();
    });

    it("do not stand between the person and an agent that runs already", async () => {
      said([{ id: "m1", role: "user", created: 1, content: [] }]);
      await expect(look()).resolves.toBeUndefined();
    });

    it("do not matter where the folder is gone", async () => {
      pathExists.mockResolvedValue(false);
      await expect(look()).resolves.toBeUndefined();
    });
  });
});

describe("a copy of the repo that was moved", () => {
  const moved = "/code/app";
  /** The change is here, its copy is gone, and these are there. */
  const only = async (...places: string[]) => {
    await go();
    done.length = 0;
    pathExists.mockImplementation(async (path) =>
      places.includes(path as string),
    );
  };

  it("is found where the person picked it since, and the folder stays", async () => {
    await only(moved, folder);
    useLocalWork.setState({ repoFolders: { "harbour/app": moved } });
    expect(await go({ change: taken })).toBe(true);
    expect(git.repairWorktree).toHaveBeenCalledExactlyOnceWith(moved, folder);
    expect(git.fetchRepo).toHaveBeenLastCalledWith(moved);
    expect(workOn("c1")).toMatchObject({ repoFolder: moved, folder });
  });

  it("takes the change from nobody while it is not known", async () => {
    await only(folder);
    await expect(startWork({ ...wish, change: taken })).rejects.toThrow(
      "Your copy of harbour/app is no longer at /repos/app",
    );
    expect(server.codeChange).not.toHaveBeenCalled();
  });
});

describe("a press of Start whose answer got lost", () => {
  const attempt = (call: number) =>
    (server.startCode.mock.calls[call][1] as { attempt: string }).attempt;

  it("is the same one when it is pressed again, and another one after that", async () => {
    server.startCode.mockRejectedValueOnce(new Error("No connection"));
    await expect(startWork(wish)).rejects.toThrow("No connection");
    // Only the first line goes to the server.
    await go({ words: "Show the tide\nOn both maps" });
    expect(attempt(1)).toBe(attempt(0));
    await go();
    expect(attempt(2)).not.toBe(attempt(0));
  });

  it("is another one when something else is wanted", async () => {
    server.startCode.mockRejectedValueOnce(new Error("No connection"));
    await expect(startWork(wish)).rejects.toThrow("No connection");
    await go({ words: "A louder horn" });
    expect(attempt(1)).not.toBe(attempt(0));
  });

  it("begins anew when what it made was dropped meanwhile", async () => {
    server.startCode
      .mockRejectedValueOnce(new Error("No connection"))
      .mockRejectedValueOnce(new HqServerError("Dropped", 409, "dropped"));
    await expect(startWork(wish)).rejects.toThrow("No connection");
    expect(await go()).toBe(true);
    expect(attempt(1)).toBe(attempt(0));
    expect(attempt(2)).not.toBe(attempt(0));
  });
});

it("keeps what was typed for the pull request, and forgets why it was not sent", async () => {
  await go();
  const words = { title: "Tide", what: "The map shows it", tryIt: "" };
  changeWork("c1", { words });
  useParcels.setState({ c1: { failure: "Cole went on with it" } });
  await go({ change: taken });
  expect(workOn("c1")?.words).toEqual(words);
  expect(useParcels.getState()).toEqual({});
});

describe("when a step does not work", () => {
  it("made nothing when the server said no", async () => {
    server.startCode.mockRejectedValue(new Error("Only an admin can do this"));
    await expect(startWork(wish)).rejects.toThrow("Only an admin can do this");
    expect(done).toEqual(["exists"]);
    expect(useLocalWork.getState().work).toEqual({});
    // And it can be pressed again.
    server.startCode.mockResolvedValue(start);
    expect(await go()).toBe(true);
  });

  const failing = [
    {
      name: "the newest code",
      step: "fetching",
      fail: () => git.fetchRepo.mockRejectedValue("No connection to GitHub"),
      title: "The newest code did not arrive from GitHub",
      detail: "No connection to GitHub",
      kept: { folder: "", sessionId: "" },
    },
    {
      name: "the folder",
      step: "folder",
      fail: () => git.createWorktree.mockRejectedValue("The disk is full"),
      title: "The folder for it was not made",
      detail: "The disk is full",
      kept: { folder: "", sessionId: "" },
    },
    {
      name: "the engine",
      step: "agent",
      fail: () => chat.startup.mockRejectedValue(new Error("It did not start")),
      title: "The agent did not start",
      detail: "It did not start",
      kept: { folder, sessionId: "" },
    },
    {
      name: "the conversation",
      step: "agent",
      fail: () => chat.createSession.mockRejectedValue(new Error("Too many")),
      title: "The agent did not start",
      detail: "Too many",
      kept: { folder, sessionId: "" },
    },
    {
      name: "how much it asks",
      step: "agent",
      fail: () =>
        chat.mode.mockRejectedValue(
          new PermissionModeError("Claude Code did not take the setting"),
        ),
      title: "Nothing was handed to the agent",
      detail: "Claude Code did not take the setting",
      kept: { folder, sessionId: "s1" },
    },
    {
      name: "handing it over",
      step: "handing",
      fail: () => chat.send.mockRejectedValue(new Error("It hung up")),
      title: "The agent did not get it",
      detail: "It hung up",
      kept: { folder, sessionId: "s1" },
    },
  ];

  it.each(
    failing,
  )("says so about $name and keeps what was made", async (one) => {
    one.fail();
    expect(await go()).toBe(false);
    expect(usePreparing.getState().c1).toEqual({
      words: wish.words,
      step: one.step,
      failure: { title: one.title, detail: one.detail, needsSignIn: false },
    });
    // The person's words wait for an agent, also after HQ was closed.
    expect(workOn("c1")).toMatchObject({ ...one.kept, unsent: wish.words });
  });

  it("sends no prompt when it could not be set how much the agent asks", async () => {
    chat.mode.mockRejectedValue(new PermissionModeError("No"));
    await go();
    expect(chat.send).not.toHaveBeenCalled();
  });

  it("goes on where it stopped when it is pressed again", async () => {
    chat.mode.mockRejectedValueOnce(new PermissionModeError("No"));
    await go();
    done.length = 0;
    chat.sessions = ["s1"];
    expect(await go({ change: change({ status: "coding" }) })).toBe(true);
    expect(done).not.toContain("folder");
    expect(done).not.toContain("session");
    expect(workOn("c1")?.unsent).toBeUndefined();
    expect(usePreparing.getState()).toEqual({});
  });

  it("offers the way to sign in when nobody is", async () => {
    chat.createSession.mockRejectedValue(new Error("Authentication required"));
    await go();
    expect(usePreparing.getState().c1.failure).toMatchObject({
      title: "Nobody is signed in to Claude Code on this computer",
      needsSignIn: true,
    });
  });

  it("stops quietly when it was taken off this computer meanwhile", async () => {
    git.fetchRepo.mockImplementation(async () => {
      useLocalWork.setState({ work: {} });
    });
    expect(await go()).toBe(false);
    expect(usePreparing.getState()).toEqual({});
    expect(git.createWorktree).not.toHaveBeenCalled();
    expect(useLocalWork.getState().work).toEqual({});
  });
});

it("makes a title of the first line", () => {
  expect(titleFrom("  Show the tide \nAnd more")).toBe("Show the tide");
  expect(titleFrom("a".repeat(200))).toHaveLength(160);
});
