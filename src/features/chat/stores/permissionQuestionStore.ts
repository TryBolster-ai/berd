import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import { useMemo } from "react";
import { create } from "zustand";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";

export const PERMISSION_CANCELLED: RequestPermissionResponse = {
  outcome: { outcome: "cancelled" },
};

export interface PermissionQuestion {
  /** Ours, because an agent can ask twice about the same step. */
  id: string;
  request: RequestPermissionRequest;
  /** The agent waits for this, and nothing it wants happens before. */
  respond: (response: RequestPermissionResponse) => void;
}

interface PermissionQuestionState {
  /** In the order the agent asked. Only the first is on screen. */
  questionsBySessionId: Record<string, PermissionQuestion[]>;
  add: (question: PermissionQuestion) => void;
  /** The person chose one of the options of the request. */
  answer: (request: RequestPermissionRequest, optionId: string) => void;
  /** Nobody can or needs to answer any more. Counts as "no". */
  withdraw: (request: RequestPermissionRequest) => void;
  withdrawAll: (sessionId: string) => void;
}

/**
 * What agents wait for a person to decide. Not kept anywhere: when the app or
 * the connection goes away, so does the agent that asked.
 */
export const usePermissionQuestionStore = create<PermissionQuestionState>(
  (set, get) => {
    const settle = (
      request: RequestPermissionRequest,
      response: RequestPermissionResponse,
    ) => {
      const { sessionId } = request;
      const questions = get().questionsBySessionId[sessionId] ?? [];
      const question = questions.find((entry) => entry.request === request);
      if (!question) return;
      const others = questions.filter((entry) => entry !== question);
      const { [sessionId]: _questions, ...rest } = get().questionsBySessionId;
      // First off the screen, then the answer: whoever hears of the answer must
      // not find the question still waiting.
      set({
        questionsBySessionId: others.length
          ? { ...rest, [sessionId]: others }
          : rest,
      });
      question.respond(response);
    };

    return {
      questionsBySessionId: {},

      add: (question) =>
        set(({ questionsBySessionId }) => {
          const { sessionId } = question.request;
          return {
            questionsBySessionId: {
              ...questionsBySessionId,
              [sessionId]: [
                ...(questionsBySessionId[sessionId] ?? []),
                question,
              ],
            },
          };
        }),

      answer: (request, optionId) =>
        settle(request, { outcome: { outcome: "selected", optionId } }),

      withdraw: (request) => settle(request, PERMISSION_CANCELLED),

      withdrawAll: (sessionId) => {
        for (const { request } of get().questionsBySessionId[sessionId] ?? []) {
          settle(request, PERMISSION_CANCELLED);
        }
      },
    };
  },
);

export interface WaitingQuestion {
  sessionId: string;
  /** The name of the chat, not what is asked: that may hold paths and commands. */
  title: string;
}

/**
 * The chats in which an agent waits for a person, one entry for each chat. For
 * a host that has to say so while the chat itself is not on screen.
 */
export function useWaitingQuestions(): WaitingQuestion[] {
  const questions = usePermissionQuestionStore(
    (state) => state.questionsBySessionId,
  );
  const sessions = useChatSessionStore((state) => state.sessions);
  return useMemo(
    () =>
      Object.keys(questions).map((sessionId) => ({
        sessionId,
        title:
          sessions.find((session) => session.id === sessionId)?.title ?? "",
      })),
    [questions, sessions],
  );
}
