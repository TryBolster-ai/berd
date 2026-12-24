import { NotConnected } from "./index.mjs";

const ANSWER = /^\/api\/v1\/agents\/([^/]+)\/answer$/;
const OLD_ANSWER = "/api/v1/agent-plugins/turn/stream";
/** A load balancer closes a connection that is quiet for a minute. */
const STILL_HERE_MS = 20_000;

/** Why there is no answer, in words for whoever asked. */
function reasonOf(err, agentId) {
  if (err instanceof NotConnected) return err.message;
  console.error(`[agents] @${agentId} gave no answer:`, err.message);
  if (err.busy)
    return `${err.model} is too busy right now. Try again in a minute.`;
  // `model` is on what a provider says, such as that its credit is used up.
  return err.statusCode || err.model
    ? err.message
    : "Something went wrong in HQ. Try again.";
}

/**
 * Asking an agent about a message. Returns null when the path is not that.
 *
 * The answer is a list of JSON values, one a line, while the agent works. `text` is the
 * next piece of what it writes, `again` says to forget it, `waiting` says nothing. The
 * last line is `{ done, answered }` with the message or reply that was posted, or
 * `{ error, needsAi }` with the reason in words. `needsAi` shows below it which AI account
 * to connect or repair: there is none, or its key is refused.
 */
export async function handleAgentRoute({
  req,
  pathname,
  userId,
  workspace,
  readBody,
  agents,
}) {
  const [, agentId] = ANSWER.exec(pathname) ?? [];
  if (!agentId || req.method !== "POST") return null;
  if (!userId) return { status: 401, body: { error: "Sign in first" } };
  const asked = await readBody();
  return {
    async stream(write) {
      const waiting = setInterval(
        () => write({ waiting: true }),
        STILL_HERE_MS,
      );
      try {
        const result = await agents.answer({
          agentId: decodeURIComponent(agentId),
          userId,
          workspace,
          threadKey: String(asked.threadKey ?? ""),
          messageId: String(asked.messageId ?? ""),
          replyId: asked.replyId ? String(asked.replyId) : null,
          inThread: Boolean(asked.inThread || asked.replyId),
          addressed: asked.addressed !== false,
          timeZone: asked.timeZone,
          say: write,
        });
        write({ done: true, ...result });
      } catch (err) {
        write({
          error: reasonOf(err, agentId),
          needsAi: Boolean(err.needsAi),
        });
      } finally {
        clearInterval(waiting);
      }
    },
  };
}

/**
 * The same for a desktop app from before the server posted answers itself. That one
 * posts whatever comes back in the name of the agent.
 *
 * It makes up a reply when it gets none, so it gets the reason in the place of the
 * answer. That at least is true.
 */
export async function handleOldAgentRoute({
  req,
  pathname,
  userId,
  workspace,
  readBody,
  agents,
}) {
  if (pathname !== OLD_ANSWER || req.method !== "POST") return null;
  const { agentId, threadKey, prompt } = await readBody();
  return {
    async events(emit) {
      emit("start", { sessionId: `turn-${Date.now()}`, agentId });
      const answer = await agents
        .invoke({
          agentId,
          prompt,
          userId,
          threadKey: threadKey || null,
          fullSnapshot: workspace,
          onDelta: (text) => emit("delta", { text }),
        })
        .then((it) => (it.live ? it : { ...it, live: true, text: it.reason }))
        .catch((err) => ({ live: true, text: reasonOf(err, agentId) }));
      emit("done", answer);
    },
  };
}
