import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatSession,
  useChatSessionStore,
} from "@/features/chat/stores/chatSessionStore";
import {
  asksPerson,
  inheritPermissionMode,
  keepChosenPermissionMode,
  usePermissionModeStore,
} from "@/features/chat/stores/permissionModeStore";
import { applyChosenPermissionMode } from "./applyPermissionMode";
import {
  PermissionModeError,
  setPermissionMode,
  usePermissionMode,
} from "./permissionMode";

const mocks = vi.hoisted(() => ({ setSessionMode: vi.fn() }));

vi.mock("@/shared/api/acpApi", () => ({
  setSessionMode: (...args: unknown[]) => mocks.setSessionMode(...args),
}));

function useHarness(harnessId: string) {
  useChatSessionStore.setState({
    sessions: [
      { id: "chat", title: "Chat", executionTarget: { harnessId } },
    ] as ChatSession[],
  });
}

/** What the person sees on the chat. */
const modeOnScreen = () =>
  renderHook(() => usePermissionMode("chat")).result.current;

/** What the next start of the app, or another window, finds. */
function readAgain() {
  usePermissionModeStore.setState({ chosenBySessionId: {} });
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
}

describe("permission mode of a chat", () => {
  beforeEach(() => {
    localStorage.clear();
    usePermissionModeStore.setState({ chosenBySessionId: {} });
    mocks.setSessionMode.mockReset();
    mocks.setSessionMode.mockResolvedValue(undefined);
    useHarness("claude-acp");
  });

  it("does not ask in a chat that nobody set to ask", async () => {
    expect(asksPerson("chat")).toBe(false);
    expect(modeOnScreen()).toBe("auto");

    await applyChosenPermissionMode("chat", "claude-acp");
    expect(mocks.setSessionMode).not.toHaveBeenCalled();
  });

  it("counts as asking before the agent hears of it", async () => {
    mocks.setSessionMode.mockImplementation(async () => {
      expect(asksPerson("chat")).toBe(true);
    });

    await setPermissionMode("chat", "ask");

    expect(mocks.setSessionMode).toHaveBeenCalledExactlyOnceWith(
      "chat",
      "approve",
    );
  });

  it.each([
    ["ask", "approve"],
    ["edits", "smart_approve"],
    ["risky", "risky_approve"],
    ["plan", "chat"],
    ["auto", "auto"],
  ] as const)("calls %s what goose calls it", async (mode, gooseMode) => {
    await setPermissionMode("chat", mode);
    expect(mocks.setSessionMode).toHaveBeenCalledWith("chat", gooseMode);
    expect(modeOnScreen()).toBe(mode);
  });

  it("still asks after a restart", async () => {
    await setPermissionMode("chat", "ask");
    readAgain();
    expect(asksPerson("chat")).toBe(true);
    expect(modeOnScreen()).toBe("ask");
  });

  it("hears of a choice made in another window", () => {
    localStorage.setItem(
      "goose:chat-permission-modes",
      JSON.stringify({ chat: "plan", other: "nonsense" }),
    );
    readAgain();
    expect(usePermissionModeStore.getState().chosenBySessionId).toEqual({
      chat: "plan",
    });
  });

  it("starts without choices when what was kept can not be read", () => {
    localStorage.setItem("goose:chat-permission-modes", "{");
    readAgain();
    expect(usePermissionModeStore.getState().chosenBySessionId).toEqual({});
  });

  it("does not tell the agent when the choice can not be kept", async () => {
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("full");
      });
    await expect(setPermissionMode("chat", "ask")).rejects.toThrow("full");
    setItem.mockRestore();
    expect(mocks.setSessionMode).not.toHaveBeenCalled();
  });

  it("keeps the careful choice when the agent can not be told", async () => {
    mocks.setSessionMode.mockRejectedValue(new Error("connection closed"));
    await expect(setPermissionMode("chat", "ask")).rejects.toThrow(
      PermissionModeError,
    );
    expect(asksPerson("chat")).toBe(true);
  });

  it("goes on asking when the agent can not be told to stop asking", async () => {
    await setPermissionMode("chat", "ask");
    mocks.setSessionMode.mockRejectedValue(new Error("connection closed"));
    await expect(setPermissionMode("chat", "auto")).rejects.toThrow(
      PermissionModeError,
    );
    expect(modeOnScreen()).toBe("ask");
  });

  it("changes nothing when the agent has no such mode, and says why", async () => {
    useHarness("cursor-agent");
    await expect(setPermissionMode("chat", "ask")).rejects.toThrow(
      /never asks before it does something/,
    );
    expect(mocks.setSessionMode).not.toHaveBeenCalled();
    expect(modeOnScreen()).toBe("auto");

    useHarness("codex-acp");
    await expect(setPermissionMode("chat", "plan")).rejects.toThrow(
      /can't only plan/,
    );
  });

  it("says what is really in force with Codex", async () => {
    useHarness("codex-acp");
    await setPermissionMode("chat", "ask");
    expect(mocks.setSessionMode).toHaveBeenCalledWith("chat", "approve");
    expect(modeOnScreen()).toBe("edits");
    expect(asksPerson("chat")).toBe(true);
  });

  it("follows the choice and the agent on screen", async () => {
    const { result } = renderHook(() => usePermissionMode("chat"));
    expect(result.current).toBe("auto");
    await act(() => setPermissionMode("chat", "ask"));
    expect(result.current).toBe("ask");
    act(() => useHarness("codex-acp"));
    expect(result.current).toBe("edits");
  });

  it("gives a copy of a chat the same choice, and a copy of any other none", () => {
    keepChosenPermissionMode("chat", "ask");
    inheritPermissionMode("chat", "copy");
    inheritPermissionMode("other", "copy of other");
    expect(asksPerson("copy")).toBe(true);
    expect(asksPerson("copy of other")).toBe(false);
  });
});

describe("before a prompt goes out", () => {
  beforeEach(() => {
    localStorage.clear();
    usePermissionModeStore.setState({ chosenBySessionId: {} });
    mocks.setSessionMode.mockReset();
    mocks.setSessionMode.mockResolvedValue(undefined);
  });

  it("tells an agent that was picked later what holds for it", async () => {
    keepChosenPermissionMode("chat", "edits");
    await applyChosenPermissionMode("chat", "claude-acp");
    await applyChosenPermissionMode("chat", "codex-acp");
    expect(mocks.setSessionMode.mock.calls).toEqual([
      ["chat", "smart_approve"],
      ["chat", "approve"],
    ]);
  });

  it("refuses an agent that would not ask", async () => {
    keepChosenPermissionMode("chat", "ask");
    await expect(applyChosenPermissionMode("chat", "pi-acp")).rejects.toThrow(
      PermissionModeError,
    );
    expect(mocks.setSessionMode).not.toHaveBeenCalled();
  });

  it("leaves a missing sign-in to those who know the way out", async () => {
    keepChosenPermissionMode("chat", "ask");
    const error = new Error("Authentication required");
    mocks.setSessionMode.mockRejectedValue(error);
    await expect(applyChosenPermissionMode("chat", "goose")).rejects.toBe(
      error,
    );
  });
});
