import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { home } from "@/features/bolster-hq/products/__tests__/examples";
import { useProducts } from "@/features/bolster-hq/products/useProducts";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";
import { requestOpenSettings } from "@/features/settings/lib/settingsEvents";
import HqCodingHost from "../HqCodingHost";
import { type LocalWork, useLocalWork } from "../localWork";
import { ask as askBeforeStart, useQuestions } from "../mayStart";
import { useParcels } from "../sendWork";

const { appWindow, hooks, still } = vi.hoisted(() => ({
  appWindow: {
    onCloseRequested: vi.fn(),
    close: vi.fn(async () => {}),
    unlisten: vi.fn(),
  },
  hooks: {
    useSessionHost: vi.fn(),
    useCompletionNotifications: vi.fn(),
    useShellTheme: vi.fn(),
  },
  still: { sayStillAtIt: vi.fn(), stop: vi.fn() },
}));
vi.mock("sonner", () => ({
  toast: { message: vi.fn(), warning: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => appWindow,
}));
vi.mock("@/features/chat/hooks/useSessionHost", () => hooks);
vi.mock("@/shared/hooks/useCompletionNotifications", () => hooks);
vi.mock("@/shared/theme/ThemeProvider", () => hooks);
vi.mock("../stillAtIt", () => still);
vi.mock("../agents/AgentSetup", () => ({
  AgentSetupDialog: () => <p>Your agents</p>,
}));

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
const asks = (sessionId: string) => ({
  [sessionId]: [
    {
      id: "q",
      request: {
        sessionId,
        toolCall: { toolCallId: "q", title: "rm -rf /secret/place" },
        options: [],
      },
      respond: () => {},
    },
  ],
});
const ask = (questionsBySessionId: object) =>
  act(() =>
    usePermissionQuestionStore.setState({ questionsBySessionId } as never),
  );
const press = (call: unknown[]) =>
  act(() => (call[1] as { action: { onClick(): void } }).action.onClick());

beforeEach(() => {
  vi.clearAllMocks();
  appWindow.onCloseRequested.mockResolvedValue(appWindow.unlisten);
  still.sayStillAtIt.mockReturnValue(still.stop);
  useLocalWork.setState({ work: { c1: work } });
  useParcels.setState({}, true);
  usePermissionQuestionStore.setState({ questionsBySessionId: {} });
  useChatStore.setState({
    activeSessionId: null,
    isViewingActiveSession: false,
  });
  useChatSessionStore.setState({
    sessions: [{ id: "s1", title: "Show the tide" }] as never,
  });
  useProducts.setState({ home: home(), place: { page: "all" } });
});

describe("an agent that is about to start beside files that run by themselves", () => {
  const hook = {
    path: ".claude/settings.local.json",
    added: 1,
    removed: 0,
    isDeleted: false,
    patch: "@@ -0,0 +1 @@\n+a hook",
    id: "1a2b",
    isUntracked: true,
  };
  const asked = async () => {
    const { unmount } = render(<HqCodingHost />);
    let answer = Promise.resolve(false);
    act(() => {
      answer = askBeforeStart("c1", [hook]);
    });
    const dialog = screen.getByRole("dialog", {
      name: "Before the agent starts",
    });
    expect(dialog).toHaveTextContent("Show the tide");
    expect(dialog).toHaveTextContent(hook.path);
    expect(dialog).toHaveTextContent("+a hook");
    return { answer, unmount };
  };
  beforeEach(() => useQuestions.setState({}, true));

  it("waits for the person on whatever page they are, and for their yes", async () => {
    const { answer } = await asked();
    await userEvent.click(
      screen.getByRole("button", { name: "I looked, go on" }),
    );
    expect(await answer).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useLocalWork.getState().work.c1.agreedTo).toHaveLength(1);
  });

  it("does not start after “Not now”, nor when the question is only closed", async () => {
    const { answer, unmount } = await asked();
    await userEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(await answer).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useLocalWork.getState().work.c1.agreedTo).toBeUndefined();
    unmount();

    const next = await asked();
    await userEvent.keyboard("{Escape}");
    expect(await next.answer).toBe(false);
  });
});

describe("a question of an agent", () => {
  it("calls the person who looks at something else, without what it asks", () => {
    render(<HqCodingHost />);
    ask(asks("s1"));
    expect(toast.message).toHaveBeenCalledOnce();
    const [call] = vi.mocked(toast.message).mock.calls;
    expect(call[0]).toBe("The agent waits for your answer");
    expect(call[1]).toMatchObject({
      description: "Show the tide",
      duration: Number.POSITIVE_INFINITY,
    });
    expect(JSON.stringify(call)).not.toContain("secret");

    press(call);
    expect(useProducts.getState().place).toMatchObject({
      productId: "boats",
      tab: "code",
      codingId: "c1",
    });
  });

  it("calls nobody who looks at it, and stops calling once it was answered", () => {
    act(() =>
      useChatStore.setState({
        activeSessionId: "s1",
        isViewingActiveSession: true,
      }),
    );
    render(<HqCodingHost />);
    ask(asks("s1"));
    expect(toast.message).not.toHaveBeenCalled();
    act(() => useChatStore.setState({ isViewingActiveSession: false }));
    expect(toast.message).toHaveBeenCalledOnce();
    ask({});
    expect(toast.dismiss).toHaveBeenCalledOnce();
  });

  it("calls for a chat of classic Berd, too, and says where it is", () => {
    render(<HqCodingHost />);
    ask(asks("a chat of classic Berd"));
    expect(toast.message).toHaveBeenCalledOnce();
    press(vi.mocked(toast.message).mock.calls[0]);
    expect(toast.message).toHaveBeenLastCalledWith(
      "This chat is in the classic view",
      expect.anything(),
    );
  });
});

describe("a notification that an agent is done", () => {
  const go = (sessionId: string) =>
    act(() => hooks.useCompletionNotifications.mock.lastCall?.[0](sessionId));

  it("opens its change", () => {
    render(<HqCodingHost />);
    go("s1");
    expect(useProducts.getState().place).toMatchObject({ codingId: "c1" });
  });

  it("says where a chat of classic Berd is, which HQ cannot show", () => {
    render(<HqCodingHost />);
    go("other");
    expect(toast.message).toHaveBeenCalledWith(
      "This chat is in the classic view",
      expect.anything(),
    );
    expect(useProducts.getState().place).toEqual({ page: "all" });
  });
});

describe("settings the chat asks for", () => {
  it("opens the agents here and says where the others are", async () => {
    render(<HqCodingHost />);
    act(() => requestOpenSettings("providers"));
    expect(screen.getByText("Your agents")).toBeVisible();
    act(() => requestOpenSettings("notifications"));
    expect(toast.message).toHaveBeenCalledWith(
      "This is set in the classic view",
      expect.anything(),
    );
  });
});

describe("telling the server that somebody is at it", () => {
  it("goes on for as long as HQ is open, and says when a change was lost", () => {
    const { unmount } = render(<HqCodingHost />);
    act(() =>
      still.sayStillAtIt.mock.calls[0][0]("c1", work, "Cole Reed went on"),
    );
    const [call] = vi.mocked(toast.warning).mock.calls;
    expect(call[1]).toMatchObject({ description: "Cole Reed went on" });
    press(call);
    expect(useProducts.getState().place).toMatchObject({ codingId: "c1" });
    unmount();
    expect(still.stop).toHaveBeenCalledOnce();
  });
});

describe("closing HQ", () => {
  const sending = (step?: "sending") =>
    act(() => useParcels.setState(step ? { c1: { step } } : {}, true));
  /** Whether the window was kept from closing, and an update from restarting. */
  const close = () => {
    const event = { preventDefault: vi.fn() };
    act(() => appWindow.onCloseRequested.mock.lastCall?.[0](event));
    return event.preventDefault.mock.calls.length > 0;
  };
  const restart = () =>
    !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

  it("is nobody's business while nothing is sent", () => {
    render(<HqCodingHost />);
    expect(appWindow.onCloseRequested).not.toHaveBeenCalled();
    expect(restart()).toBe(false);
  });

  it("asks first while a change is on its way", async () => {
    render(<HqCodingHost />);
    sending("sending");
    await waitFor(() => expect(appWindow.onCloseRequested).toHaveBeenCalled());
    expect(restart()).toBe(true);
    expect(close()).toBe(true);
    expect(
      screen.getByRole("dialog", { name: "A change is being sent" }),
    ).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Wait for it" }));
    expect(appWindow.close).not.toHaveBeenCalled();
    // Once it was sent nothing is in the way any more.
    sending();
    expect(appWindow.unlisten).toHaveBeenCalled();
    expect(restart()).toBe(false);
  });

  it("closes all the same when the person says so", async () => {
    render(<HqCodingHost />);
    sending("sending");
    await waitFor(() => expect(appWindow.onCloseRequested).toHaveBeenCalled());
    close();
    await userEvent.click(screen.getByRole("button", { name: "Close anyway" }));
    expect(appWindow.unlisten).toHaveBeenCalled();
    await waitFor(() => expect(appWindow.close).toHaveBeenCalledOnce());
  });
});
