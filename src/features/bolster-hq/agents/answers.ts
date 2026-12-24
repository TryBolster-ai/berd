import { create } from "zustand";
import { newId } from "../lib/ids";
import { askAgent, NoAnswer, type Posted, type Question } from "./askAgent";

/** An answer that this person waits for, or that did not come. */
export interface Answer {
  id: string;
  question: Question;
  /** The agent, as it is shown. */
  handle: string;
  name: string;
  /** Only they see it. */
  askedBy: string;
  /** So far. */
  text: string;
  /** Why there is none, once that is clear. */
  failed?: { reason: string; needsAi: boolean };
}

/* Not kept when the app closes: the server goes on by itself, and a question that
   failed yesterday is asked again by writing it again. */
export const useAnswers = create<{ answers: Answer[] }>(() => ({
  answers: [],
}));

const change = (id: string, to: Partial<Answer>) =>
  useAnswers.setState((s) => ({
    answers: s.answers.map((a) => (a.id === id ? { ...a, ...to } : a)),
  }));

export const dismissAnswer = (id: string) =>
  useAnswers.setState((s) => ({
    answers: s.answers.filter((a) => a.id !== id),
  }));

/** Where an answer shows: in a conversation, or in one of its threads. */
const placeOf = ({ threadKey, inThread, messageId }: Question) =>
  inThread ? `${threadKey} ${messageId}` : threadKey;

/**
 * Asks agents and keeps what this person sees of it.
 *
 * In one place agents answer one after another, as each has to know what was said
 * before. Different places do not wait for each other.
 *
 * @param serverUrl where HQ is
 * @param show puts an answer on screen. The live updates bring it too, but not when they
 *   are interrupted
 */
export function createAnswering({
  serverUrl,
  show,
}: {
  serverUrl: () => string;
  show: (threadKey: string, posted: Posted) => void;
}) {
  const queues = new Map<string, Promise<void>>();

  const run = async ({ id, question }: Answer) => {
    try {
      const posted = await askAgent(
        question,
        (text) => change(id, { text }),
        serverUrl(),
      );
      if (posted) show(question.threadKey, posted);
      dismissAnswer(id);
    } catch (err) {
      // Nobody asked, so nobody waits for it.
      if (!question.addressed) return dismissAnswer(id);
      change(id, {
        text: "",
        failed: {
          reason: err instanceof Error ? err.message : "Something went wrong.",
          needsAi: err instanceof NoAnswer && err.needsAi,
        },
      });
    }
  };

  const enqueue = (answer: Answer) => {
    const place = placeOf(answer.question);
    const before = queues.get(place) ?? Promise.resolve();
    const done = before.then(() => run(answer));
    queues.set(place, done);
    void done.then(() => {
      if (queues.get(place) === done) queues.delete(place);
    });
    return done;
  };

  return {
    /** Resolves when it is answered or when it is clear that it will not be. */
    ask(asked: Pick<Answer, "question" | "handle" | "name" | "askedBy">) {
      const answer: Answer = {
        ...asked,
        id: newId("answer"),
        text: "",
      };
      useAnswers.setState((s) => ({ answers: [...s.answers, answer] }));
      return enqueue(answer);
    },

    again(id: string) {
      const answer = useAnswers.getState().answers.find((a) => a.id === id);
      if (!answer?.failed) return;
      change(id, { failed: undefined });
      void enqueue(answer);
    },

    /** An answer came by another way, such as one whose connection broke. */
    arrived(threadKey: string, handle: string) {
      useAnswers.setState((s) => {
        const answers = s.answers.filter(
          (a) =>
            !a.failed ||
            a.handle !== handle ||
            a.question.threadKey !== threadKey,
        );
        return answers.length === s.answers.length ? s : { answers };
      });
    },
  };
}
