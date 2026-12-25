import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatSession,
  useChatSessionStore,
} from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";
import { useQuestionToasts } from "../useQuestionToasts";

vi.mock("sonner", () => ({
  toast: { message: vi.fn(), dismiss: vi.fn() },
}));

const request = (sessionId: string, toolCallId = "step") =>
  ({
    sessionId,
    toolCall: { toolCallId, title: "rm -rf /secret/place" },
    options: [],
  }) satisfies RequestPermissionRequest;
const questions = () => usePermissionQuestionStore.getState();
const ask = (asked: RequestPermissionRequest) =>
  act(() =>
    questions().add({
      id: asked.toolCall.toolCallId,
      request: asked,
      respond: vi.fn(),
    }),
  );
const lookAt = (activeSessionId: string | null) =>
  act(() =>
    useChatStore.setState({
      activeSessionId,
      isViewingActiveSession: activeSessionId !== null,
    }),
  );
const press = () => {
  const options = vi.mocked(toast.message).mock.lastCall?.[1];
  act(() => (options?.action as unknown as { onClick(): void }).onClick());
};

describe("useQuestionToasts", () => {
  const openChat = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    usePermissionQuestionStore.setState({ questionsBySessionId: {} });
    useChatSessionStore.setState({
      sessions: [
        { id: "tide", title: "Show the tide" },
        { id: "wind", title: "Show the wind" },
      ] as ChatSession[],
    });
    lookAt(null);
  });

  it("calls the person until they answer, without what is asked", () => {
    renderHook(() => useQuestionToasts(openChat));
    const asked = request("tide");
    ask(asked);

    expect(toast.message).toHaveBeenCalledExactlyOnceWith(
      "The agent waits for your answer",
      expect.objectContaining({
        description: "Show the tide",
        duration: Number.POSITIVE_INFINITY,
      }),
    );
    expect(
      JSON.stringify(vi.mocked(toast.message).mock.lastCall),
    ).not.toContain("secret");

    press();
    expect(openChat).toHaveBeenCalledExactlyOnceWith("tide");

    act(() => questions().withdraw(asked));
    expect(toast.dismiss).toHaveBeenCalledOnce();
    expect(vi.mocked(toast.dismiss).mock.lastCall?.[0]).toBe(
      vi.mocked(toast.message).mock.lastCall?.[1]?.id,
    );
  });

  it("calls once for a chat, however much it asks", () => {
    renderHook(() => useQuestionToasts(openChat));
    ask(request("tide", "one"));
    ask(request("tide", "two"));
    ask(request("wind"));
    expect(
      vi.mocked(toast.message).mock.calls.map(([, more]) => more?.description),
    ).toEqual(["Show the tide", "Show the wind"]);
  });

  it("calls nobody who looks at the question, but does when they leave it", () => {
    renderHook(() => useQuestionToasts(openChat));
    lookAt("tide");
    ask(request("tide"));
    expect(toast.message).not.toHaveBeenCalled();
    lookAt("wind");
    expect(toast.message).toHaveBeenCalledOnce();
    lookAt("tide");
    expect(toast.dismiss).toHaveBeenCalledOnce();
  });

  it("goes the way that is right when it is pressed", () => {
    const { rerender } = renderHook((open) => useQuestionToasts(open), {
      initialProps: vi.fn(),
    });
    ask(request("tide"));
    rerender(openChat);
    press();
    expect(openChat).toHaveBeenCalledExactlyOnceWith("tide");
  });
});
