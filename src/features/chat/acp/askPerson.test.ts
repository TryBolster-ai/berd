import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatSession,
  useChatSessionStore,
} from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import {
  PERMISSION_CANCELLED,
  usePermissionQuestionStore,
} from "@/features/chat/stores/permissionQuestionStore";
import { askPerson } from "./askPerson";

const CHAT = "chat";

function question(
  toolCallId: string,
  sessionId = CHAT,
): RequestPermissionRequest {
  return {
    sessionId,
    toolCall: { toolCallId, title: "Run command · ls" },
    options: [
      { optionId: "once", name: "Once", kind: "allow_once" },
      { optionId: "no", name: "No", kind: "reject_once" },
    ],
  };
}

const waiting = (sessionId = CHAT) =>
  (
    usePermissionQuestionStore.getState().questionsBySessionId[sessionId] ?? []
  ).map(({ request }) => request.toolCall.toolCallId);

const store = () => useChatStore.getState();
const { answer } = usePermissionQuestionStore.getState();

function startTurn(sessionId = CHAT) {
  store().setChatState(sessionId, "streaming");
  store().setActiveRunId(sessionId, "run");
}

/** goose says first that the run is over, and answers the prompt after it. */
function endTurn(sessionId = CHAT) {
  store().setActiveRunId(sessionId, null);
  store().setChatState(sessionId, "idle");
}

describe("asking the person", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    endTurn();
    endTurn("other");
    useChatStore.setState({ messagesBySession: {}, sessionStateById: {} });
    useChatSessionStore.setState({
      sessions: [{ id: CHAT, title: "Chat" }] as ChatSession[],
    });
    usePermissionQuestionStore.setState({ questionsBySessionId: {} });
    startTurn();
  });

  afterEach(() => {
    endTurn();
    endTurn("other");
    vi.useRealTimers();
  });

  it("waits for the person and gives the agent their answer", async () => {
    const asked = question("a");
    const response = askPerson(asked);
    expect(waiting()).toEqual(["a"]);
    answer(asked, "once");
    await expect(response).resolves.toEqual({
      outcome: { outcome: "selected", optionId: "once" },
    });
    expect(waiting()).toEqual([]);
  });

  it("keeps several questions in the order in which they came", async () => {
    const [first, second] = [question("a"), question("b")];
    const responses = [askPerson(first), askPerson(second)];
    expect(waiting()).toEqual(["a", "b"]);
    answer(first, "no");
    expect(waiting()).toEqual(["b"]);
    answer(second, "once");
    await expect(Promise.all(responses)).resolves.toEqual([
      { outcome: { outcome: "selected", optionId: "no" } },
      { outcome: { outcome: "selected", optionId: "once" } },
    ]);
  });

  it("takes all of them away when the person stops the turn", async () => {
    const responses = [askPerson(question("a")), askPerson(question("b"))];
    store().setRunCancellationPending(CHAT, true);
    expect(waiting()).toEqual([]);
    await expect(Promise.all(responses)).resolves.toEqual([
      PERMISSION_CANCELLED,
      PERMISSION_CANCELLED,
    ]);
  });

  it("asks nothing new while the turn is being stopped", async () => {
    store().setRunCancellationPending(CHAT, true);
    await expect(askPerson(question("a"))).resolves.toEqual(
      PERMISSION_CANCELLED,
    );
    expect(waiting()).toEqual([]);
  });

  it("takes them away when the turn is over, and only those of this chat", async () => {
    startTurn("other");
    const response = askPerson(question("a"));
    void askPerson(question("b", "other"));
    endTurn();
    await expect(response).resolves.toEqual(PERMISSION_CANCELLED);
    expect(waiting("other")).toEqual(["b"]);
  });

  it("takes them away when the chat is archived", async () => {
    const response = askPerson(question("a"));
    useChatSessionStore.setState({
      sessions: [
        { id: CHAT, title: "Chat", archivedAt: "2026-01-01" },
      ] as ChatSession[],
    });
    await expect(response).resolves.toEqual(PERMISSION_CANCELLED);
  });

  it("takes them away when the connection drops", async () => {
    const connection = new AbortController();
    const response = askPerson(question("a"), connection.signal);
    connection.abort();
    await expect(response).resolves.toEqual(PERMISSION_CANCELLED);
    expect(waiting()).toEqual([]);
    await expect(askPerson(question("b"), connection.signal)).resolves.toEqual(
      PERMISSION_CANCELLED,
    );
  });

  it("does not show the questions that goose sends again when the turn ends", async () => {
    const asked = question("a");
    const first = askPerson(asked);
    answer(asked, "once");
    await first;

    const settled = vi.fn();
    const repeated = askPerson(question("a"));
    void repeated.then(settled);
    await vi.advanceTimersByTimeAsync(10);
    // Any answer now would make goose cancel the turn that is just finishing.
    expect(settled).not.toHaveBeenCalled();
    expect(waiting()).toEqual([]);

    endTurn();
    await expect(repeated).resolves.toEqual(PERMISSION_CANCELLED);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(waiting()).toEqual([]);
  });

  it("keeps them back while the last words of a turn are on their way", async () => {
    const asked = question("a");
    void askPerson(asked);
    answer(asked, "once");
    void askPerson(question("a"));
    store().setActiveRunId(CHAT, null);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(waiting()).toEqual([]);
  });

  it("asks again when the agent really wants the same step once more", async () => {
    const asked = question("a");
    void askPerson(asked);
    answer(asked, "once");
    const again = question("a");
    const response = askPerson(again);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(waiting()).toEqual(["a"]);
    answer(again, "no");
    await expect(response).resolves.toMatchObject({
      outcome: { optionId: "no" },
    });
  });

  it("asks at once about the same step in the next turn", () => {
    const asked = question("a");
    void askPerson(asked);
    answer(asked, "once");
    endTurn();
    startTurn();
    void askPerson(question("a"));
    expect(waiting()).toEqual(["a"]);
  });

  it("asks in a chat whose turn it does not know of", async () => {
    endTurn();
    const asked = question("unknown");
    const response = askPerson(asked);
    store().setPendingAssistantProvider(CHAT, null);
    expect(waiting()).toEqual(["unknown"]);
    answer(asked, "once");
    await expect(response).resolves.toMatchObject({
      outcome: { optionId: "once" },
    });

    // Nobody would ever say that this turn is over, so it must not wait for it.
    void askPerson(question("unknown"));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(waiting()).toEqual(["unknown"]);
  });

  describe("the card of the step", () => {
    const statusOfCard = () => {
      const [block] = store().messagesBySession[CHAT][0].content;
      return block.type === "toolRequest" ? block.status : undefined;
    };

    beforeEach(() => {
      store().addMessage(CHAT, {
        id: "message",
        role: "assistant",
        created: 1,
        content: [
          {
            type: "toolRequest",
            id: "a",
            name: "Edit files",
            arguments: {},
            status: "in_progress",
          },
        ],
      });
    });

    it("stops counting when the person said no", async () => {
      const asked = question("a");
      const response = askPerson(asked);
      answer(asked, "no");
      await response;
      expect(statusOfCard()).toBe("stopped");
    });

    it("goes on when the person said yes", async () => {
      const asked = question("a");
      const response = askPerson(asked);
      answer(asked, "once");
      await response;
      expect(statusOfCard()).toBe("in_progress");
    });
  });
});
