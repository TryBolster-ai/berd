import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatSession,
  useChatSessionStore,
} from "@/features/chat/stores/chatSessionStore";
import {
  PERMISSION_CANCELLED,
  usePermissionQuestionStore,
  useWaitingQuestions,
} from "../permissionQuestionStore";

function add(sessionId: string, respond = vi.fn()) {
  const request = {
    sessionId,
    toolCall: { toolCallId: "a", title: "Run command · cat secret.txt" },
    options: [],
  } satisfies RequestPermissionRequest;
  usePermissionQuestionStore
    .getState()
    .add({ id: crypto.randomUUID(), request, respond });
  return { request, respond };
}

describe("questions that wait", () => {
  beforeEach(() => {
    usePermissionQuestionStore.setState({ questionsBySessionId: {} });
    useChatSessionStore.setState({
      sessions: [
        { id: "one", title: "First chat" },
        { id: "two", title: "Second chat" },
      ] as ChatSession[],
    });
  });

  it("answers each question once", () => {
    const { request, respond } = add("one");
    const { answer, withdraw } = usePermissionQuestionStore.getState();
    answer(request, "yes");
    answer(request, "no");
    withdraw(request);
    expect(respond).toHaveBeenCalledExactlyOnceWith({
      outcome: { outcome: "selected", optionId: "yes" },
    });
  });

  it("is off the screen before the agent hears the answer", () => {
    const respond = vi.fn(() =>
      expect(
        usePermissionQuestionStore.getState().questionsBySessionId,
      ).toEqual({}),
    );
    const { request } = add("one", respond);
    usePermissionQuestionStore.getState().answer(request, "yes");
    expect(respond).toHaveBeenCalledOnce();
  });

  it("takes back all questions of one chat only", () => {
    const [first, second, other] = [add("one"), add("one"), add("two")];
    usePermissionQuestionStore.getState().withdrawAll("one");
    expect(first.respond).toHaveBeenCalledWith(PERMISSION_CANCELLED);
    expect(second.respond).toHaveBeenCalledWith(PERMISSION_CANCELLED);
    expect(other.respond).not.toHaveBeenCalled();
  });

  it("names each chat once, by its title and not by what is asked", () => {
    const { result } = renderHook(() => useWaitingQuestions());
    expect(result.current).toEqual([]);
    act(() => {
      add("one");
      add("one");
      add("two");
      add("unknown");
    });
    expect(result.current).toEqual([
      { sessionId: "one", title: "First chat" },
      { sessionId: "two", title: "Second chat" },
      { sessionId: "unknown", title: "" },
    ]);
  });
});
