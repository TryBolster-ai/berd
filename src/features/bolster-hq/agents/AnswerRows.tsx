import { PageNeeds } from "../apps/AppNeeds";
import { Avatar } from "../chat/Avatar";
import { MessageText } from "../chat/MessageText";
import { agentOfThread } from "../lib/directMessages";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { type Answer, dismissAnswer, useAnswers } from "./answers";

/**
 * The answers that this person waits for, below what was said. Everyone else sees that
 * the agent is typing, and the answer when it is there.
 *
 * When none comes, it says why. HQ used to make up an answer then.
 *
 * @param threadOf the message whose thread this is. Without it, the conversation itself
 */
export function AnswerRows({
  threadKey,
  threadOf,
}: {
  threadKey: string;
  threadOf?: string;
}) {
  const me = useBolsterHqStore((s) => s.currentUserId);
  const messages = useBolsterHqStore((s) => s.messages[threadKey]);
  const answers = useAnswers((s) => s.answers);
  const here = answers.filter(
    ({ question: q, askedBy, text }) =>
      askedBy === me &&
      q.threadKey === threadKey &&
      (threadOf ? q.inThread && q.messageId === threadOf : !q.inThread) &&
      // One that was not asked for may stay quiet, and "thinking" would promise more.
      (q.addressed || text) &&
      // Nobody waits for the answer to a message that was deleted.
      messages?.some((m) => m.id === q.messageId),
  );
  return here.map((answer, i) => (
    <Row
      key={answer.id}
      answer={answer}
      // Agents answer in turn.
      waits={here.slice(0, i).some((a) => !a.failed)}
      narrow={Boolean(threadOf)}
      // A chat with an agent already asks for it above the message box.
      asksForAi={Boolean(threadOf) || !agentOfThread(threadKey)}
    />
  ));
}

function Row({
  answer: { id, handle, name, text, failed },
  waits,
  narrow,
  asksForAi,
}: {
  answer: Answer;
  waits: boolean;
  narrow: boolean;
  asksForAi: boolean;
}) {
  return (
    <div className={narrow ? "" : "px-5 py-2 flex items-start gap-3"}>
      {!narrow && <Avatar author={handle} isAgent />}
      <div className="flex-1 min-w-0">
        <div className="flex items-center flex-wrap gap-1.5">
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            {handle}
          </span>
          {!narrow && (
            <span
              className="text-xs px-1.5 py-0.2 rounded-(--b-radius)"
              style={{
                background: "var(--b-cement-200)",
                color: "var(--b-pitch-600)",
              }}
            >
              {name}
            </span>
          )}
        </div>
        {failed ? (
          <Failed
            id={id}
            reason={failed.reason}
            needsAi={failed.needsAi && asksForAi}
          />
        ) : text ? (
          <MessageText text={text} />
        ) : (
          <p
            role="status"
            className={`text-sm ${waits ? "" : "animate-pulse"}`}
            style={{ color: "var(--b-pitch-500)" }}
          >
            {waits ? "Answers next" : "Thinking…"}
          </p>
        )}
      </div>
    </div>
  );
}

function Failed({
  id,
  reason,
  needsAi,
}: {
  id: string;
  reason: string;
  /** Whether to offer to connect an AI account here. */
  needsAi: boolean;
}) {
  const again = useBolsterHqStore((s) => s.askAgentAgain);
  return (
    <div
      role="alert"
      className="mt-1 p-3 rounded-(--b-radius) max-w-lg space-y-2"
      style={{
        background: "var(--b-page)",
        border: "1px solid var(--b-pitch-200)",
      }}
    >
      <p className="text-xs" style={{ color: "var(--b-pitch)" }}>
        No answer. {reason}
      </p>
      {needsAi && <PageNeeds page="agents" />}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => again(id)}
          className="b-btn b-btn-secondary"
        >
          Try again
        </button>
        <button
          type="button"
          onClick={() => dismissAnswer(id)}
          className="b-btn b-btn-ghost"
        >
          Dismiss
        </button>
        <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          Only you see this
        </span>
      </div>
    </div>
  );
}
