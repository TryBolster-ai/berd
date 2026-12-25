import {
  registerAssistantCancellationTarget,
  resolveAssistantCancellation,
} from "@/features/chat/lib/sendCore";
import { isSessionRunning } from "@/features/chat/lib/sessionActivity";
import { getSessionPromptOwner } from "@/features/chat/lib/sessionPromptOwnership";
import { flushBufferedStreamingUpdatesForSession } from "@/features/chat/acp/liveStreamingUpdates";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { acpCancelSession } from "@/shared/api/acp";
import { formatAcpErrorMessage } from "@/shared/api/acpErrors";
import { createSystemNotificationMessage } from "@/shared/types/messages";

const cancellationOwnerBySession = new Map<string, symbol>();
const cancellationPromiseBySession = new Map<string, Promise<boolean>>();
const unsentPromptBySession = new Map<string, AbortController>();

/**
 * Remember a prompt that is still being prepared, so that Stop finds it before
 * it reaches the agent. By session and not by screen: whoever stops the chat
 * need not be the one that sent the prompt.
 */
export function trackUnsentPrompt(sessionId: string): {
  signal: AbortSignal;
  release: () => void;
} {
  const abort = new AbortController();
  unsentPromptBySession.set(sessionId, abort);
  return {
    signal: abort.signal,
    release: () => {
      if (unsentPromptBySession.get(sessionId) === abort) {
        unsentPromptBySession.delete(sessionId);
      }
    },
  };
}

export function abortUnsentPrompt(sessionId: string): void {
  unsentPromptBySession.get(sessionId)?.abort();
}

function markMessageStopped(sessionId: string, messageId: string) {
  useChatStore.getState().updateMessage(sessionId, messageId, (message) => {
    if (
      message.metadata?.completionStatus === "completed" ||
      message.metadata?.completionStatus === "error" ||
      message.metadata?.completionStatus === "stopped"
    ) {
      return message;
    }

    return {
      ...message,
      metadata: {
        ...message.metadata,
        completionStatus: "stopped",
      },
      content: message.content.map((block) =>
        block.type === "toolRequest" && block.status === "in_progress"
          ? { ...block, status: "stopped" }
          : block,
      ),
    };
  });
}

/**
 * Stop what the agent of a chat is doing, from the chat itself or from
 * anywhere else, whether or not it is on screen. Resolves to false when the
 * agent could not be told; the chat then says why.
 *
 * Questions that wait for the person go away with it, see `askPerson`. Safe to
 * call twice: the second call waits for the first. Safe for a chat whose turn
 * is already over, too: whoever stops it from elsewhere can not always know.
 */
export function stopSession(sessionId: string): Promise<boolean> {
  const chatStore = useChatStore.getState();
  const runtime = chatStore.getSessionRuntime(sessionId);
  const pendingCancellation = cancellationPromiseBySession.get(sessionId);
  if (runtime.isRunCancellationPending && pendingCancellation) {
    return pendingCancellation;
  }

  abortUnsentPrompt(sessionId);
  const activeStreamingMessageId = runtime.streamingMessageId;
  // The chat counts as stopping until its turn has ended. Without a turn that
  // can end, only this can say that it is over: when the agent has not begun
  // yet, or was done before. Such a chat used to stay "stopping", so that it
  // took no message and answered the next questions with no. A chat can look
  // idle while its prompt is being prepared or is still ending. That one says
  // itself when it is over.
  const isTurnOver =
    !isSessionRunning(runtime.chatState) && !getSessionPromptOwner(sessionId);
  const shouldClearPendingAfterCancel =
    runtime.activeRunId === null &&
    (runtime.chatState === "thinking" || isTurnOver);
  const cancellationOwner = Symbol(sessionId);
  cancellationOwnerBySession.set(sessionId, cancellationOwner);
  const ownsCancellation = () =>
    cancellationOwnerBySession.get(sessionId) === cancellationOwner;
  const ownsPendingCancellation = () =>
    ownsCancellation() &&
    useChatStore.getState().getSessionRuntime(sessionId)
      .isRunCancellationPending;
  const clearPendingIfNoActiveRun = () => {
    if (!ownsPendingCancellation()) return;
    const latestStore = useChatStore.getState();
    const latestRuntime = latestStore.getSessionRuntime(sessionId);
    if (
      latestRuntime.isRunCancellationPending &&
      latestRuntime.activeRunId === null
    ) {
      latestStore.settleActiveRun(sessionId);
    }
  };

  chatStore.setRunCancellationPending(sessionId, true);
  const cancelledPromptOwner = activeStreamingMessageId
    ? registerAssistantCancellationTarget(sessionId, activeStreamingMessageId)
    : null;
  flushBufferedStreamingUpdatesForSession(sessionId, { flushSubtitle: true });
  chatStore.setChatState(sessionId, "idle");
  chatStore.setPendingAssistantProvider(sessionId, null);
  // Cancel the backend ACP session to stop orphaned streaming/tool events. We
  // send cancellation even while still "thinking" before ACP has created a
  // visible assistant message; that is exactly when users need interruption
  // most for long-running tool calls.
  const cancellation = acpCancelSession(sessionId)
    .then((wasCancelled) => {
      if (!ownsCancellation()) return wasCancelled;
      if (activeStreamingMessageId) {
        if (wasCancelled) {
          markMessageStopped(sessionId, activeStreamingMessageId);
        }
        resolveAssistantCancellation(cancelledPromptOwner, wasCancelled);
      }
      if (
        ownsPendingCancellation() &&
        (!wasCancelled || shouldClearPendingAfterCancel)
      ) {
        clearPendingIfNoActiveRun();
      }
      return wasCancelled;
    })
    .catch((err) => {
      if (!ownsCancellation()) return false;
      if (activeStreamingMessageId) {
        resolveAssistantCancellation(cancelledPromptOwner, false);
      }
      if (!ownsPendingCancellation()) return false;
      const errorMessage = formatAcpErrorMessage(err);
      const latestStore = useChatStore.getState();
      latestStore.addMessage(
        sessionId,
        createSystemNotificationMessage(errorMessage, "error"),
      );
      latestStore.setError(sessionId, errorMessage);
      clearPendingIfNoActiveRun();
      return false;
    })
    .finally(() => {
      if (cancellationOwnerBySession.get(sessionId) === cancellationOwner) {
        cancellationOwnerBySession.delete(sessionId);
        cancellationPromiseBySession.delete(sessionId);
      }
    });

  cancellationPromiseBySession.set(sessionId, cancellation);
  return cancellation;
}
