import crypto from "node:crypto";
import {
  canUserAccessAgent,
  canUserAccessThread,
  isOpenThread,
} from "../auth/auth.mjs";
import { brainIdsForAnswer, readersOfAnswer } from "../brains/forAnswer.mjs";
import { clockTime } from "./clock.mjs";
import { createConversations, transcript } from "./conversation.mjs";
import { createSpeech, readAnswer } from "./directives.mjs";
import { createLookups } from "./lookups.mjs";
import { picturesIn } from "./pictures.mjs";
import { questionPrompt, systemPrompt } from "./prompt.mjs";

/** Times it may look something up before it has to answer. */
const MAX_LOOKS = 4;
/** Things it may look up at once. */
const MAX_AT_ONCE = 6;
/** For one answer, and what it thinks before that counts too. */
const MAX_TOKENS = 8_000;
/** Agents that ask each other. */
const MAX_DEPTH = 2;
/** What a person may ask in one go, in letters. */
const MAX_QUESTION = 60_000;

/** Why an agent gave no answer, in words for the person who asked. */
export class AgentError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/* An agent that is set to run on Claude Code or Codex answers with a model of the same
   company when that is connected. It is only a wish: what someone picks for the agent
   in Settings comes first. */
const companyOf = (harness = "") => {
  if (/claude/i.test(harness)) return "anthropic";
  return /codex/i.test(harness) ? "openai" : undefined;
};

/**
 * Agents that people talk with.
 *
 * The app used to make up an answer when no model gave one, so people were told of work
 * that never happened. Here an agent answers, or HQ says why it did not.
 *
 * @param complete asks a model, see services/modelGateway.mjs
 * @param searchBrain finds documents in brains
 * @param remember saves a document in a brain for a person
 * @param files finds and reads files for an answer
 * @param blobs what was sent along with messages
 * @param post puts an answer in a conversation: `(threadKey, { message })`, or
 *   `(threadKey, { msgId, reply })` for one in a thread
 * @param typing tells the others in a conversation that someone starts or stops writing
 */
export function createAgents({
  db,
  complete,
  searchBrain,
  remember,
  files,
  blobs,
  post,
  typing,
  now = () => new Date().toISOString(),
}) {
  const conversations = createConversations({ db });
  const lookUp = createLookups({ db, searchBrain, files, complete });
  const find = (workspace, idOrHandle) => {
    const id = String(idOrHandle ?? "")
      .replace(/^@/, "")
      .trim();
    if (!id) throw new AgentError("Name an agent");
    const agent = workspace?.agents?.find(
      (a) => a.id === id || a.handle === `@${id}`,
    );
    return { id, agent };
  };

  /** Saves what an answer wants remembered. */
  const save = async (wanted, { agent, id, userId, brainIds, onTool }) => {
    const saved = [];
    for (const { parts } of wanted) {
      const [relPath, title, ...rest] = parts;
      const content = rest.join(" | ");
      if (!relPath || !title || !content || !brainIds.length) continue;
      try {
        const it = await remember(
          {
            repoId: brainIds[0],
            relPath,
            title,
            content,
            author: agent?.handle || `@${id}`,
          },
          userId,
        );
        saved.push({ ...it, title });
        onTool?.({
          kind: "brain_commit",
          relPath: it.relPath,
          commitHash: it.commitHash,
          title,
        });
      } catch {
        // Not a path, or a document this person may not change.
      }
    }
    return saved;
  };

  /**
   * Has an agent answer a question.
   *
   * @param userId who asks, and what the agent may do is what they may do
   * @param threadKey where the answer is posted. It decides what the agent may use, see
   *   readersOfAnswer. Without it, that is only what everyone may read
   * @param conversation what was said before, from createConversations(). Left out, it is
   *   the end of `threadKey`, when this person may read that
   * @param author who wrote the question, when that is somebody else
   * @param addressed whether they named the agent. If not, it may stay quiet
   * @param onDelta gets the answer while it is written
   * @param onAgain what was written so far does not count, as it had to look something up
   */
  async function invoke({
    agentId,
    prompt,
    userId,
    threadKey = null,
    fullSnapshot: workspace,
    callerAgentId = null,
    provider,
    model,
    maxTokens = MAX_TOKENS,
    depth = 0,
    visitedAgents = new Set(),
    conversation,
    author,
    pictures = [],
    addressed = true,
    timeZone,
    onDelta,
    onAgain,
    onTool,
  }) {
    const { id, agent } = find(workspace, agentId);
    if (depth > MAX_DEPTH)
      throw new AgentError("Agents asked each other too many times");
    if (visitedAgents.has(id))
      throw new AgentError(`@${id} is already being asked`);
    // Also when another agent asks: it must not open an agent to someone who may not
    // use it.
    if (agent && userId && !canUserAccessAgent(agent, userId))
      throw new AgentError(
        `You cannot ask ${agent.handle}${callerAgentId ? ` through @${callerAgentId}` : ""}`,
        403,
      );

    const isKnown = Boolean(workspace && userId);
    const readers = isKnown
      ? readersOfAnswer(workspace, userId, threadKey)
      : null;
    const brainIds = isKnown
      ? brainIdsForAnswer(workspace, userId, threadKey)
      : ["repo-brain-pub"];
    // What others may know of a private conversation is chosen after it, see
    // brains/chatReview.mjs. The agent used to save it here, where all could read it.
    const maySave =
      !threadKey || !workspace || isOpenThread(workspace, threadKey);
    const question = String(prompt ?? "").slice(0, MAX_QUESTION);
    const me = agent?.handle ?? `@${id}`;
    const mayRead =
      threadKey && isKnown && canUserAccessThread(workspace, threadKey, userId);
    // An agent that is asked by another one gets only the question.
    const before =
      conversation ??
      (mayRead && !callerAgentId
        ? await conversations.latest(threadKey, question)
        : []);
    const brainHits = searchBrain({
      query: question,
      allowedRepoIds: brainIds,
      limit: 5,
      letters: 600,
    });
    const related = await files.related(userId, question, readers);
    const place = { workspace, userId, agentId: id, readers, brainIds };
    const asker = callerAgentId
      ? `@${callerAgentId}`
      : (workspace?.people?.find((p) => p.id === userId)?.name ?? "Someone");

    const system = systemPrompt({
      agent,
      workspace: workspace ?? { people: [], agents: [], channels: [] },
      readers,
      maySave,
      caller: callerAgentId && `@${callerAgentId}`,
    });
    const log = [
      questionPrompt({
        now: now(),
        zone: timeZone,
        place: mayRead ? placeName(workspace, threadKey) : "",
        said: transcript(before, { me, zone: timeZone }),
        brain: brainHits
          .map((h) => `- ${h.title} (${h.relPath}): ${h.snippet}`)
          .join("\n"),
        files: related
          .map((f) => `- "${f.title}" (id ${f.fileId}): ${f.snippet}`)
          .join("\n"),
        asker,
        author,
        question,
        addressed,
      }),
    ];
    const delegatedCalls = [];

    /** Asks another agent, which answers for the same readers. */
    const askPeer = async ([target = "", ...rest]) => {
      const peerId = target.replace(/^@/, "");
      const entry = { targetAgentId: peerId, prompt: rest.join(" | ") };
      try {
        const reply = await invoke({
          agentId: peerId,
          prompt: entry.prompt,
          userId,
          threadKey,
          fullSnapshot: workspace,
          callerAgentId: id,
          provider,
          model,
          timeZone,
          depth: depth + 1,
          visitedAgents: new Set([...visitedAgents, id]),
        });
        Object.assign(entry, { live: reply.live, text: reply.text });
      } catch (err) {
        Object.assign(entry, { blocked: true, error: err.message });
      }
      delegatedCalls.push(entry);
      onTool?.({ kind: "agent_call", ...entry });
      return entry.text || entry.error || "It gave no answer.";
    };

    const totals = { costUsd: 0, inputTokens: 0, outputTokens: 0 };
    for (let looks = 0; ; looks += 1) {
      const isLast = looks === MAX_LOOKS;
      const result = await complete({
        provider: provider ?? companyOf(agent?.harness),
        model,
        systemPrompt: system,
        prompt: log.length > 1 ? log : log[0],
        images: pictures,
        agentId: id,
        userId: userId || "system",
        maxTokens,
        effort: "medium",
        onChunk: onDelta && createSpeech(onDelta),
      });
      for (const key of Object.keys(totals)) totals[key] += result[key] ?? 0;
      const answer = readAnswer(result.text);
      const wanted = answer.looks.slice(0, MAX_AT_ONCE);
      if (result.live && wanted.length > 0 && !isLast) {
        onAgain?.();
        const found = await Promise.all(
          wanted.map(async ({ name, parts }) => {
            if (name === "call" && callerAgentId)
              return "You were asked by an agent yourself, so answer without another.";
            return name === "call"
              ? askPeer(parts)
              : lookUp(name, parts.join(" | "), place);
          }),
        );
        log.push(
          `<your_answer>\n${result.text}\n</your_answer>`,
          `<found>\n${found.map((f, i) => `[[${wanted[i].name}: ${wanted[i].parts.join(" | ")}]]\n${f}`).join("\n\n")}\n</found>${
            looks + 1 === MAX_LOOKS ? "\n\nAnswer now with what you have." : ""
          }`,
        );
        continue;
      }
      const brainCommits = maySave
        ? await save(answer.remember, { agent, id, userId, brainIds, onTool })
        : [];
      return {
        ...result,
        ...totals,
        text: answer.text || null,
        quiet: !addressed && answer.quiet && !answer.text,
        agentId: id,
        callerAgentId,
        brainHitsCount: brainHits.length,
        enforcedRepoIds: brainIds,
        toolTrace: { brainCommits, delegatedCalls },
      };
    }
  }

  /** What an answer looks like in a conversation. */
  const asMessage = (agent, result, timeZone) => {
    const notes = result.toolTrace.brainCommits;
    return {
      id: `msg-agent-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      author: agent.handle,
      badge: agent.name,
      isAgent: true,
      time: clockTime(now(), timeZone),
      text: result.cutOff
        ? `${result.text}\n\n*It got too long and stops here. Ask for the rest.*`
        : result.text,
      ...(notes.length > 0 && {
        card: {
          title: notes.map((n) => n.title).join(", "),
          sub: "Saved to the company brain",
        },
      }),
      reactions: [],
      replies: [],
      deliveryStatus: "sent",
    };
  };

  /**
   * Has an agent answer a message where it stands, and posts the answer there for
   * everyone who can read it. The server does all of it, so the answer also comes when
   * whoever asked has closed the app. The browser used to post it, or lose it.
   *
   * Resolves to `{ answered }`, with what was posted. It is false when the agent chose
   * to stay quiet, or when the question was deleted while it thought.
   *
   * @param messageId the message, or the one whose thread the question is in
   * @param replyId the question, when it is a reply in that thread
   * @param inThread puts the answer in the thread of that message
   * @param say gets `{ text }` while it is written, and `{ again: true }` when what was
   *   written so far does not count
   */
  async function answer({
    agentId,
    userId,
    threadKey,
    messageId,
    replyId = null,
    inThread = false,
    addressed = true,
    timeZone,
    workspace,
    say = () => {},
  }) {
    const { agent } = find(workspace, agentId);
    // The same answer for a private agent or place as for none.
    if (!canUserAccessAgent(agent, userId))
      throw new AgentError("That agent does not exist", 404);
    if (!canUserAccessThread(workspace, threadKey, userId))
      throw new AgentError("That conversation does not exist", 404);
    const where = { threadKey, messageId, replyId, inThread };
    const asked = await conversations.around(where);
    if (!asked) return { answered: false };

    // The answer neither waits for this nor fails with it, and one after the other, so
    // that nobody is left typing.
    let told = Promise.resolve();
    const others = (is) => {
      told = told
        .then(() => typing({ threadKey, agent, userId, is }))
        .catch((err) => console.error("[agents] typing:", err.message));
    };
    others(true);
    try {
      const result = await invoke({
        agentId: agent.id,
        prompt: asked.question.text,
        userId,
        threadKey,
        fullSnapshot: workspace,
        conversation: asked.before,
        author: asked.question.author,
        pictures: await picturesIn(blobs, threadKey, [
          ...asked.before.slice(-3),
          asked.question,
        ]),
        addressed,
        timeZone,
        onDelta: (text) => say({ text }),
        onAgain: () => say({ again: true }),
      });
      if (!result.live) throw new NotConnected(result.reason);
      if (result.quiet) return { answered: false };
      if (!result.text)
        throw new AgentError("It did not come to an answer. Try again.", 502);
      // They took the question back while it was thinking.
      if (!(await conversations.around(where))) return { answered: false };
      const message = asMessage(agent, result, timeZone);
      const { id, author, isAgent, time, text, deliveryStatus } = message;
      const posted = inThread
        ? {
            msgId: messageId,
            reply: { id, author, isAgent, time, text, deliveryStatus },
          }
        : { message };
      await post(threadKey, posted);
      return { answered: true, ...posted };
    } finally {
      others(false);
    }
  }

  return { invoke, answer };
}

/** There is no AI account to answer with. Trying again does not help. */
export class NotConnected extends AgentError {
  constructor(reason) {
    super(reason, 409);
    this.needsAi = true;
  }
}

/** Where a conversation is, so that an agent knows who reads along. */
function placeName(workspace, threadKey) {
  const channel = workspace.channels.find((c) => c.id === threadKey);
  if (channel)
    return channel.private
      ? `#${channel.name}, a private channel`
      : `#${channel.name}, a channel everyone in HQ can read`;
  return threadKey.startsWith("dm:to-agent:")
    ? "a private chat with the person who writes to you"
    : "a private conversation between two people";
}
