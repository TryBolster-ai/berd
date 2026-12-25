import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  isSessionActivelyViewed,
  useChatStore,
} from "@/features/chat/stores/chatStore";
import { useWaitingQuestions } from "@/features/chat/stores/permissionQuestionStore";

const idOf = (sessionId: string) => `waiting-question-${sessionId}`;

/**
 * Calls the person when an agent waits for an answer and they are looking at
 * something else. The question itself is only in its chat, so without this an
 * agent could wait for hours while its chat looks busy. Every shell that shows
 * chats calls it once, for all chats: they go on whichever shell is on screen.
 *
 * It stays until they answer or go there, because the agent waits just as long.
 * What it asks is not in it: that can be a command or a path, and somebody may
 * be looking at the same screen.
 *
 * @param openChat takes the person to the chat, or says where it is
 */
export function useQuestionToasts(openChat: (sessionId: string) => void) {
  const { t } = useTranslation("chat");
  const questions = useWaitingQuestions();
  const onScreen = useChatStore((s) =>
    questions.find(({ sessionId }) => isSessionActivelyViewed(s, sessionId)),
  )?.sessionId;
  const shown = useRef(new Set<string>());

  // A toast can stand there for long. By then the person may be somewhere else,
  // and the way to the chat is another one.
  const openChatNow = useRef(openChat);
  useEffect(() => {
    openChatNow.current = openChat;
  }, [openChat]);

  useEffect(() => {
    const wanted = questions.filter(({ sessionId }) => sessionId !== onScreen);
    for (const sessionId of shown.current) {
      if (!wanted.some((question) => question.sessionId === sessionId)) {
        toast.dismiss(idOf(sessionId));
        shown.current.delete(sessionId);
      }
    }
    for (const { sessionId, title } of wanted) {
      if (shown.current.has(sessionId)) continue;
      shown.current.add(sessionId);
      toast.message(t("permissionQuestion.waiting"), {
        id: idOf(sessionId),
        description: title,
        duration: Number.POSITIVE_INFINITY,
        action: {
          label: t("permissionQuestion.answer"),
          onClick: () => openChatNow.current(sessionId),
        },
      });
    }
  }, [questions, onScreen, t]);
}
