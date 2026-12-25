import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import { isSessionRunning } from "@/features/chat/lib/sessionActivity";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import {
  PERMISSION_CANCELLED,
  usePermissionQuestionStore,
} from "@/features/chat/stores/permissionQuestionStore";

/**
 * How long a question that was asked before in the same turn is held back.
 * goose sends every question of a turn once more when the turn ends, a few
 * milliseconds before it says so. One that is still there after this is a real
 * question about the same step, for example to run a command again with more
 * rights, and the agent would wait for it for ever.
 */
const REPEAT_GRACE_MS = 1_000;

/** The questions of a turn that is going on, by session. */
interface Turn {
  askedToolCallIds: Set<string>;
  /** Lets go of the repeated questions that are held back. */
  releases: Set<() => void>;
}

const turns = new Map<string, Turn>();

function isStopping(sessionId: string): boolean {
  return useChatStore.getState().getSessionRuntime(sessionId)
    .isRunCancellationPending;
}

function isAtWork(sessionId: string): boolean {
  const { activeRunId, chatState } = useChatStore
    .getState()
    .getSessionRuntime(sessionId);
  const isArchived = Boolean(
    useChatSessionStore.getState().getSession(sessionId)?.archivedAt,
  );
  return (
    (activeRunId !== null || isSessionRunning(chatState)) &&
    !isStopping(sessionId) &&
    !isArchived
  );
}

/**
 * A question is only worth something as long as the agent is at work. goose
 * never takes one back, so this is the place where it ends: when the turn is
 * over or stopped, or the chat is archived. A dropped connection ends it
 * through the signal of the request.
 */
function currentTurn(sessionId: string): Turn {
  const existing = turns.get(sessionId);
  if (existing) return existing;

  const turn: Turn = { askedToolCallIds: new Set(), releases: new Set() };
  turns.set(sessionId, turn);
  let wasAtWork = isAtWork(sessionId);
  const check = () => {
    const atWork = isAtWork(sessionId);
    const isOver = !atWork && (wasAtWork || isStopping(sessionId));
    wasAtWork = atWork;
    if (!isOver) return;
    stopWatchingChat();
    stopWatchingSession();
    turns.delete(sessionId);
    usePermissionQuestionStore.getState().withdrawAll(sessionId);
    for (const release of turn.releases) release();
  };
  const stopWatchingChat = useChatStore.subscribe(check);
  const stopWatchingSession = useChatSessionStore.subscribe(check);
  return turn;
}

/**
 * Some agents never say how a step ended that a person did not allow (Codex
 * with a file). Its card would go on counting seconds.
 */
function markToolCallDenied(sessionId: string, toolCallId: string): void {
  const { messagesBySession, updateMessage } = useChatStore.getState();
  const message = messagesBySession[sessionId]?.findLast(({ content }) =>
    content.some(
      (block) => block.type === "toolRequest" && block.id === toolCallId,
    ),
  );
  if (!message) return;
  updateMessage(sessionId, message.id, (current) => ({
    ...current,
    content: current.content.map((block) =>
      block.type === "toolRequest" &&
      block.id === toolCallId &&
      block.status === "in_progress"
        ? { ...block, status: "stopped" }
        : block,
    ),
  }));
}

function isDenied(
  request: RequestPermissionRequest,
  { outcome }: RequestPermissionResponse,
): boolean {
  return (
    outcome.outcome === "selected" &&
    request.options.some(
      ({ optionId, kind }) =>
        optionId === outcome.optionId && kind.startsWith("reject"),
    )
  );
}

function putToPerson(
  request: RequestPermissionRequest,
  signal: AbortSignal | undefined,
): Promise<RequestPermissionResponse> {
  return new Promise((resolve) => {
    const questions = usePermissionQuestionStore.getState();
    const withdraw = () => questions.withdraw(request);
    signal?.addEventListener("abort", withdraw, { once: true });
    questions.add({
      id: crypto.randomUUID(),
      request,
      respond: (response) => {
        signal?.removeEventListener("abort", withdraw);
        if (isDenied(request, response)) {
          markToolCallDenied(request.sessionId, request.toolCall.toolCallId);
        }
        resolve(response);
      },
    });
  });
}

/**
 * Whether a question that comes a second time is a real one. It never is when
 * the turn ends now. Answering it before that is worse than useless: goose
 * takes any answer to it as a mistake and cancels the turn that is just
 * finishing.
 */
function isAskedAgain(sessionId: string, turn: Turn): Promise<boolean> {
  return new Promise((resolve) => {
    const release = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      const { activeRunId, chatState } = useChatStore
        .getState()
        .getSessionRuntime(sessionId);
      // Ending, only its last words are still on their way.
      if (activeRunId === null && isSessionRunning(chatState)) return;
      turn.releases.delete(release);
      resolve(true);
    }, REPEAT_GRACE_MS);
    turn.releases.add(release);
  });
}

/**
 * Put what an agent wants to do to the person and wait for what they say.
 * Without anybody who can still answer, the answer is no.
 */
export async function askPerson(
  request: RequestPermissionRequest,
  signal?: AbortSignal,
): Promise<RequestPermissionResponse> {
  const { sessionId, toolCall } = request;
  if (signal?.aborted || isStopping(sessionId)) return PERMISSION_CANCELLED;

  const turn = currentTurn(sessionId);
  if (
    turn.askedToolCallIds.has(toolCall.toolCallId) &&
    !(await isAskedAgain(sessionId, turn))
  ) {
    return PERMISSION_CANCELLED;
  }
  if (signal?.aborted) return PERMISSION_CANCELLED;

  turn.askedToolCallIds.add(toolCall.toolCallId);
  return putToPerson(request, signal);
}
