import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { askPerson } from "@/features/chat/acp/askPerson";
import { useChatStore } from "@/features/chat/stores/chatStore";
import {
  PERMISSION_CANCELLED,
  usePermissionQuestionStore,
} from "@/features/chat/stores/permissionQuestionStore";
import { isQueuedSessionReady } from "./queuedMessageReadiness";
import {
  claimSessionPrompt,
  releaseSessionPrompt,
} from "./sessionPromptOwnership";
import {
  abortUnsentPrompt,
  stopSession,
  trackUnsentPrompt,
} from "./stopSession";

const mocks = vi.hoisted(() => ({ acpCancelSession: vi.fn() }));

vi.mock("@/shared/api/acp", () => ({
  acpCancelSession: (...args: unknown[]) => mocks.acpCancelSession(...args),
  acpSendMessage: vi.fn(),
}));

const chat = () => useChatStore.getState();
const runtime = () => chat().getSessionRuntime("chat");

describe("stopSession", () => {
  beforeEach(() => {
    mocks.acpCancelSession.mockReset();
    mocks.acpCancelSession.mockResolvedValue(true);
    useChatStore.setState({ messagesBySession: {}, sessionStateById: {} });
    usePermissionQuestionStore.setState({ questionsBySessionId: {} });
    chat().addMessage("chat", {
      id: "answer",
      role: "assistant",
      created: 1,
      content: [
        {
          type: "toolRequest",
          id: "tool",
          name: "shell",
          arguments: {},
          status: "in_progress",
        },
      ],
      metadata: { completionStatus: "inProgress" },
    });
    chat().setChatState("chat", "streaming");
    chat().setStreamingMessageId("chat", "answer");
    chat().setActiveRunId("chat", "run");
  });

  it("stops the agent of a chat that is not on screen", async () => {
    const stopped = stopSession("chat");
    expect(runtime().chatState).toBe("idle");
    expect(runtime().isRunCancellationPending).toBe(true);

    await expect(stopped).resolves.toBe(true);
    expect(mocks.acpCancelSession).toHaveBeenCalledExactlyOnceWith("chat");
    const [message] = chat().messagesBySession.chat;
    expect(message.metadata?.completionStatus).toBe("stopped");
    expect(message.content[0]).toMatchObject({ status: "stopped" });
  });

  it("takes away what the agent was asking", async () => {
    const answer = askPerson({
      sessionId: "chat",
      toolCall: { toolCallId: "tool" },
      options: [],
    } satisfies RequestPermissionRequest);
    await stopSession("chat");
    await expect(answer).resolves.toEqual(PERMISSION_CANCELLED);
    expect(usePermissionQuestionStore.getState().questionsBySessionId).toEqual(
      {},
    );
  });

  it.each([
    "idle",
    "error",
  ] as const)("leaves a chat whose turn is already over ready for the next one (%s)", async (chatState) => {
    chat().settleActiveRun("chat");
    chat().setStreamingMessageId("chat", null);
    chat().setChatState("chat", chatState);

    await expect(stopSession("chat")).resolves.toBe(true);
    expect(mocks.acpCancelSession).toHaveBeenCalledOnce();
    expect(isQueuedSessionReady(runtime())).toBe(true);

    // Otherwise the next turn's questions would be answered with no, unseen.
    chat().setChatState("chat", "streaming");
    void askPerson({
      sessionId: "chat",
      toolCall: { toolCallId: "next" },
      options: [],
    } satisfies RequestPermissionRequest);
    expect(
      usePermissionQuestionStore.getState().questionsBySessionId.chat,
    ).toHaveLength(1);
  });

  it("goes on waiting for the end of a turn that is stopped once more", async () => {
    chat().setActiveRunId("chat", null);
    const prompt = claimSessionPrompt("chat");
    await stopSession("chat");
    await stopSession("chat");
    expect(runtime().isRunCancellationPending).toBe(true);
    releaseSessionPrompt("chat", prompt);
  });

  it("asks the agent only once when it is pressed twice", async () => {
    const [first, second] = [stopSession("chat"), stopSession("chat")];
    expect(second).toBe(first);
    await first;
    expect(mocks.acpCancelSession).toHaveBeenCalledOnce();
  });

  it("says so in the chat when the agent can not be told", async () => {
    mocks.acpCancelSession.mockRejectedValue(new Error("Connection closed"));
    await expect(stopSession("chat")).resolves.toBe(false);
    expect(chat().messagesBySession.chat.at(-1)?.content[0]).toMatchObject({
      type: "systemNotification",
      text: "Connection closed",
    });
  });
});

describe("a prompt that has not gone out yet", () => {
  beforeEach(() => {
    mocks.acpCancelSession.mockResolvedValue(true);
  });

  it("is given up by a stop from anywhere, in this chat only", async () => {
    const here = trackUnsentPrompt("chat");
    const elsewhere = trackUnsentPrompt("other");
    await stopSession("chat");
    expect(here.signal.aborted).toBe(true);
    expect(elsewhere.signal.aborted).toBe(false);
    here.release();
    elsewhere.release();
  });

  it("is out of reach once it is done, but the one after it is not", () => {
    const first = trackUnsentPrompt("chat");
    const second = trackUnsentPrompt("chat");
    first.release();
    abortUnsentPrompt("chat");
    expect(first.signal.aborted).toBe(false);
    expect(second.signal.aborted).toBe(true);
    second.release();
    expect(() => abortUnsentPrompt("chat")).not.toThrow();
  });
});
