import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchCommand } from "@/features/berdctl/commands/registry";
import { usePendingSessionWorkspaceActivationDrain } from "@/features/berdctl/bridge/usePendingSessionWorkspaceActivationDrain";
import { useChangeSessionFolder } from "@/features/chat/hooks/useChangeSessionFolder";
import { setPermissionMode } from "@/features/chat/lib/permissionMode";
import { loadSessionMessages } from "@/features/chat/lib/sessionActivation";
import type { SessionExecutionTarget } from "@/features/chat/lib/sessionExecutionTarget";
import {
  resetSessionTargetCoordinatorsForTests,
  transitionSessionTarget,
} from "@/features/chat/lib/sessionTargetCoordinator";
import {
  applyPendingSessionWorkspaceActivation,
  clearPendingSessionWorkspaceActivation,
  queueSessionWorkspaceActivation,
} from "@/features/chat/lib/sessionWorkspaceActivation";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { useSessionWindowStore } from "@/features/chat/stores/sessionWindowStore";
import { useForkSession } from "@/features/sessions/hooks/useForkSession";
import { startPrivateVoiceDraft } from "@/features/voice-conversation/lib/privateVoiceDraft";
import {
  acpCreateSession,
  acpLoadSession,
  acpSendMessage,
  acpSetSessionConfigOption,
} from "../acp";
import { updateWorkingDir } from "../acpApi";
import {
  type AgentStart,
  AgentStartRefusedError,
  setAgentStartGuard,
} from "../agentStartGuard";

/* From everything that starts an agent down to what is said to Goose. Only the connection is
   not real, so whoever begins to start one without the guard is found out here. */

/** What Goose was told that makes it start an agent, in this order. */
const told: string[] = [];
const goose = vi.hoisted(() => ({
  fails: "",
  /** Where it says that a conversation is. */
  folder: "",
  goneFolders: [] as string[],
  /** Another one each time the connection is made anew. */
  connection: 1,
  invalidate: vi.fn(async () => {}),
}));
let sessions = 0;

const say = async <T>(what: string, answer: T): Promise<T> => {
  told.push(what);
  if (goose.fails === what) throw new Error("It hung up");
  return answer;
};
const client = {
  newSession: ({ cwd }: { cwd: string }) =>
    say(`new in ${cwd}`, { sessionId: `s${++sessions}` }),
  loadSession: ({ cwd }: { cwd: string }) => say(`load in ${cwd}`, {}),
  unstable_forkSession: ({ cwd }: { cwd: string }) =>
    say(`fork in ${cwd}`, { sessionId: `s${++sessions}` }),
  setSessionConfigOption: (o: { configId: string; value: string }) =>
    say(`${o.configId} ${o.value}`, {}),
  setSessionMode: () => say("mode", {}),
  prompt: () => say("prompt", { stopReason: "end_turn" }),
  cancel: async () => {},
  goose: new Proxy(
    {
      GooseUnstableSessionWorkingDirUpdate: (o: { workingDir: string }) =>
        say(`move to ${o.workingDir}`, {}),
      GooseUnstableSessionInfo: async (o: { sessionId: string }) => ({
        session: {
          sessionId: o.sessionId,
          cwd: goose.folder,
          _meta: { providerId: "claude-acp", modelId: "opus" },
        },
      }),
    } as Record<string, unknown>,
    { get: (known, name: string) => known[name] ?? (async () => ({})) },
  ),
};
vi.mock("@/shared/api/acpConnection", async (original) => ({
  ...(await original<object>()),
  getClient: async () => client,
  getBackendClient: async () => client,
  captureBackendConnectionGeneration: () => {
    const { connection } = goose;
    return {
      isCurrent: () => connection === goose.connection,
      invalidate: goose.invalidate,
    };
  },
}));
vi.mock("@/shared/api/pathResolver", async (original) => ({
  ...(await original<object>()),
  resolvePath: async ({ parts }: { parts: string[] }) => ({
    path: parts.join("/"),
  }),
  checkDirectoriesExist: async (folders: string[]) =>
    folders.filter((folder) => goose.goneFolders.includes(folder)),
}));
vi.mock("@/shared/api/git", async (original) => ({
  ...(await original<object>()),
  getGitState: async () => ({ isGitRepo: false }),
}));
vi.mock("@/shared/api/system", async (original) => ({
  ...(await original<object>()),
  ensureDirectory: async () => {},
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: async () => "/repos/other",
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const guard = vi.fn<(start: AgentStart) => Promise<void>>();
const refusal = "Look at the files first";
const folder = "/repos/app";
const other = "/repos/other";

/** A conversation whose agent this window did not start. */
function chat(): string {
  const id = `s${++sessions}`;
  useChatSessionStore.setState(({ sessions: before }) => ({
    sessions: [
      ...before,
      {
        id,
        title: "Tide",
        workingDir: folder,
        executionTarget: { harnessId: "claude-acp" },
        executionTargetSource: "ui",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
        messageCount: 1,
      },
    ] as never,
  }));
  return id;
}
const claude = { harnessId: "claude-acp", modelProviderId: "claude-acp" };
const opus = { ...claude, modelId: "opus", modelName: "Opus" };
const codex = { harnessId: "codex-acp", modelProviderId: "codex-acp" };
const pick = (
  sessionId: string,
  target: SessionExecutionTarget,
  over: object = {},
) =>
  transitionSessionTarget({ sessionId, target, workingDir: folder, ...over });
const askedAbout = () => guard.mock.calls.map(([start]) => start.workingDir);
const notices = (sessionId: string) =>
  JSON.stringify(useChatStore.getState().messagesBySession[sessionId] ?? []);
const toasted = () => String(vi.mocked(toast.error).mock.calls[0]?.[0]);
const words = async (start: Promise<unknown>) =>
  start.then(
    () => "",
    (error: Error) => error.message,
  );

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetSessionTargetCoordinatorsForTests();
  useChatStore.setState({ messagesBySession: {}, sessionStateById: {} });
  useChatSessionStore.setState({ sessions: [] });
  useSessionWindowStore.setState({ hasLoadedSnapshot: true });
  Object.assign(goose, {
    fails: "",
    folder,
    goneFolders: [],
    connection: 1,
  });
  told.length = 0;
  guard.mockReset().mockResolvedValue();
  setAgentStartGuard(guard);
});
afterEach(() => {
  setAgentStartGuard(null);
  vi.useRealTimers();
});

/** Everything that starts an agent: what Goose is told, which folders are asked about, and
    where the person reads why nothing came of it. */
interface Way {
  start: (sessionId: string) => Promise<unknown>;
  told: string[];
  about?: string[];
  /** Missing where it is an error for the caller, who shows it. */
  says?: (sessionId: string) => string;
}
const ways: Record<string, Way> = {
  "a new conversation": {
    start: () => acpCreateSession("claude-acp", folder, { modelId: "opus" }),
    told: [`new in ${folder}`, "provider claude-acp", "model opus"],
  },
  "a new conversation of the desk": {
    start: () =>
      useChatSessionStore
        .getState()
        .createSession({ workingDir: folder, executionTarget: claude }),
    told: [`new in ${folder}`, "provider claude-acp"],
  },
  "a fork from the list": {
    start: async (sessionId) => {
      const { result } = renderHook(() => useForkSession());
      await result.current(sessionId);
    },
    told: [`fork in ${folder}`],
    says: toasted,
  },
  "a fork by berdctl": {
    start: (sessionId) =>
      dispatchCommand(
        "sessions",
        { action: "fork", session_id: sessionId },
        {},
      ),
    told: [`fork in ${folder}`],
  },
  "another folder that the person picks": {
    start: async (sessionId) => {
      const { result } = renderHook(() => useChangeSessionFolder(sessionId));
      await act(() => result.current.changeFolder());
    },
    told: [`move to ${other}`],
    about: [folder, other],
    says: toasted,
  },
  "another folder that berdctl set": {
    start: (sessionId) => {
      queueSessionWorkspaceActivation({ sessionId, path: other, branch: null });
      return applyPendingSessionWorkspaceActivation(sessionId).finally(() =>
        clearPendingSessionWorkspaceActivation(sessionId),
      );
    },
    told: [`move to ${other}`],
    about: [folder, other],
  },
  "a conversation that is opened": {
    start: loadSessionMessages,
    told: [`load in ${folder}`],
    says: notices,
  },
  "another agent": {
    start: (sessionId) => pick(sessionId, codex),
    told: [`load in ${folder}`, "provider codex-acp"],
  },
  "how much it asks": {
    start: (sessionId) => setPermissionMode(sessionId, "ask"),
    told: ["mode"],
  },
  "how hard it thinks": {
    start: (sessionId) =>
      acpSetSessionConfigOption(sessionId, "thinking_effort", "high"),
    told: ["thinking_effort high"],
  },
};

describe.each(Object.entries(ways))("%s", (_, way) => {
  const about = way.about ?? [folder];

  it("asks the guard once, before Goose hears of it", async () => {
    guard.mockImplementation(async () => expect(told).toEqual([]));
    await way.start(chat());
    expect(askedAbout()).toEqual(about);
    expect(told).toEqual(way.told);
  });

  it("starts nothing when the guard refuses, and says why", async () => {
    guard.mockRejectedValue(new AgentStartRefusedError(refusal));
    const sessionId = chat();
    const said = await words(way.start(sessionId));
    expect(told).toEqual([]);
    expect(way.says?.(sessionId) ?? said).toContain(refusal);
    // Nothing half-made is left in the list, and the conversation is where it was.
    expect(useChatSessionStore.getState().sessions).toEqual([
      expect.objectContaining({ id: sessionId, workingDir: folder }),
    ]);
  });

  it("is as it always was without a guard", async () => {
    setAgentStartGuard(null);
    await way.start(chat());
    expect(told).toEqual(way.told);
  });
});

describe("a word to an agent that runs", () => {
  it("asks nothing, and another agent or folder does", async () => {
    const sessionId = chat();
    await pick(sessionId, claude);
    guard.mockClear();
    await pick(sessionId, claude);
    await pick(sessionId, opus);
    await setPermissionMode(sessionId, "ask");
    await acpSendMessage(sessionId, "Hello");
    await acpLoadSession(sessionId, folder);
    expect(told.slice(2)).toEqual([
      "model opus",
      "mode",
      // Said again before each prompt.
      "mode",
      "prompt",
      `load in ${folder}`,
    ]);
    expect(guard).not.toHaveBeenCalled();

    await pick(sessionId, codex);
    expect(askedAbout()).toEqual([folder]);
    await pick(sessionId, codex, { workingDir: other });
    expect(askedAbout()).toEqual([folder, other]);
  });

  it("asks when it is stopped and started again", async () => {
    const sessionId = chat();
    await pick(sessionId, claude);
    await pick(sessionId, claude, { requireReasoningEffort: true });
    expect(guard).toHaveBeenCalledTimes(2);
  });

  it("asks when the last try to start it failed", async () => {
    const sessionId = chat();
    goose.fails = "provider claude-acp";
    await expect(pick(sessionId, claude)).rejects.toThrow("It hung up");
    await setPermissionMode(sessionId, "ask");
    expect(askedAbout()).toEqual([folder, folder]);
  });

  it.each([
    ["moved", `move to ${other}`, (id: string) => updateWorkingDir(id, other)],
    ["opened", `load in ${other}`, (id: string) => acpLoadSession(id, other)],
  ])("asks about the folder that Goose says when it could not be %s elsewhere", async (_, fails, move) => {
    const sessionId = chat();
    await pick(sessionId, claude);
    goose.fails = fails;
    await expect(move(sessionId)).rejects.toThrow("It hung up");
    goose.folder = other;
    guard.mockClear();
    await setPermissionMode(sessionId, "ask");
    expect(askedAbout()).toEqual([other]);
  });

  it("asks when Goose may have been started anew", async () => {
    const sessionId = chat();
    await pick(sessionId, opus);
    goose.connection++;
    await acpSendMessage(sessionId, "Hello");
    expect(askedAbout()).toEqual([folder, folder]);
  });
});

it("lets a conversation out of a folder that is gone", async () => {
  goose.goneFolders = [folder];
  await ways["another folder that the person picks"].start(chat());
  expect(askedAbout()).toEqual([other]);
  expect(told).toEqual([`move to ${other}`]);
});

it("does not ask about an agent on another computer", async () => {
  await acpCreateSession("claude-acp", folder, { remoteHost: "harbour" });
  expect(told).toEqual([`new in ${folder}`, "provider claude-acp"]);
  expect(guard).not.toHaveBeenCalled();
});

describe("a person who needs an hour to answer", () => {
  let yes = () => {};
  const hour = () => vi.advanceTimersByTimeAsync(3_600_000);
  beforeEach(() => {
    vi.useFakeTimers();
    guard.mockReturnValueOnce(
      new Promise((resolve) => {
        yes = resolve;
      }),
    );
  });

  it("gets the agent, and nothing else had to wait", async () => {
    const sessionId = chat();
    const picked = pick(sessionId, codex);
    await vi.advanceTimersByTimeAsync(0);
    await pick(chat(), claude);
    expect(told).toEqual([`load in ${folder}`, "provider claude-acp"]);

    await hour();
    yes();
    expect(await picked).toMatchObject({ status: "committed" });
    expect(told.at(-1)).toBe("provider codex-acp");
    expect(goose.invalidate).not.toHaveBeenCalled();
  });

  it("gets the agent that they picked last", async () => {
    const sessionId = chat();
    const first = pick(sessionId, claude);
    await vi.advanceTimersByTimeAsync(0);
    const second = pick(sessionId, codex);
    yes();
    expect(await first).toMatchObject({ status: "superseded" });
    expect(await second).toMatchObject({ status: "committed" });
    expect(told.at(-1)).toBe("provider codex-acp");
  });

  it("gets the conversation opened over the connection there is by then", async () => {
    const opened = words(acpLoadSession(chat(), folder));
    await vi.advanceTimersByTimeAsync(0);
    goose.connection++;
    yes();
    expect(await opened).toBe("");
    expect(told).toEqual([`load in ${folder}`]);
  });

  it("makes no fork for a command that was told it failed", async () => {
    const deadlineMs = Date.now() + 60_000;
    const forked = words(
      dispatchCommand(
        "sessions",
        { action: "fork", session_id: chat() },
        { deadlineMs },
      ),
    );
    await hour();
    yes();
    expect(await forked).toContain("was not forked");
    expect(told).toEqual([]);
  });

  it("starts no agent for a voice draft that nobody waits for", async () => {
    const draft = startPrivateVoiceDraft(chat(), folder, "Hello");
    await hour();
    expect(askedAbout()).toEqual([folder]);
    yes();
    expect(await draft.take()).toBeNull();
    expect(told).toEqual([]);
  });
});

it("asks before a voice draft too, once for all of it", async () => {
  await startPrivateVoiceDraft(chat(), folder, "Hello").take();
  expect(askedAbout()).toEqual([folder]);
  expect(told).toEqual([`new in ${folder}`, "model opus", "mode", "prompt"]);
});

it("says in the conversation why it did not get its other folder", async () => {
  guard.mockRejectedValue(new AgentStartRefusedError(refusal));
  const sessionId = chat();
  queueSessionWorkspaceActivation({ sessionId, path: other, branch: null });
  renderHook(() => usePendingSessionWorkspaceActivationDrain());
  await vi.waitFor(() =>
    expect(notices(sessionId)).toContain(`before the next prompt. ${refusal}`),
  );
});
