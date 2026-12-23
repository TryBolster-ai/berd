import { FileError } from "../errors.mjs";
import { createAnswering } from "./answering.mjs";
import {
  canUndo,
  createChatStore,
  shown,
  withoutLastTry,
} from "./chatStore.mjs";
import { correctionOf } from "./correcting.mjs";
import { Job, Stopped } from "./job.mjs";
import { canSuggest } from "./operations.mjs";
import { createReading, cut, MAX_OTHER } from "./reading.mjs";
import { createTurns } from "./turns.mjs";
import { createWriting } from "./writing.mjs";

const MAX_ASK = 8_000;
const MAX_FILES = 5;
/** How much of the selected text is kept with a message, to show it. */
const MAX_SHOWN = 300;
/** Of what the editor says about its steps. */
const MAX_RESULT = 2_000;

/**
 * The chat beside an open file. Everyone has their own for each file, because
 * people ask an agent things they would not say in front of the others.
 *
 * The agent reads and changes only what the person asking can, whatever it is told.
 *
 * @param complete asks a model, see services/modelGateway.mjs
 * @param personaOf who a chosen agent is, or an error when this person may not use it
 */
export function createFileChats({
  db,
  lookup,
  tree,
  pages,
  content,
  search,
  databases,
  changes,
  templates,
  broadcast,
  complete,
  personaOf,
  now,
}) {
  const store = createChatStore({ db, now });
  const answer = createAnswering({
    db,
    lookup,
    tree,
    reading: createReading({ lookup, pages, content, search, databases }),
    changes,
    templates,
    complete,
    personaOf,
    now,
  });
  const active = new Set();
  const jobs = new Map();
  const inTurn = createTurns();
  const jobKey = (userId, fileId) => `${fileId} ${userId}`;
  const tell = (userId, fileId, data = {}) =>
    broadcast("file_chat", { fileId, ...data }, (id) => id === userId);

  /** Notes in the chat that its last request was stopped, when it was still open. */
  const noteStopped = async (userId, fileId) => {
    const { messages, working } = await store.load(fileId, userId);
    if (!working) return;
    const stopped = store.message("agent", "Stopped", { stopped: true });
    await store.save(fileId, userId, [...messages, stopped], false);
  };

  /** Answers one request, and always leaves the chat ready for the next. */
  const work = async (request, talk, job) => {
    const { userId, fileId } = job;
    const say = (data) => {
      if (!job.isSecret) tell(userId, fileId, data);
    };
    let reply;
    try {
      const { text, ...more } = await answer(
        userId,
        fileId,
        request,
        talk,
        job,
        say,
      );
      reply = store.message("agent", text, more);
    } catch (err) {
      if (err instanceof Stopped) return;
      if (!err.statusCode) console.error("[files] agent", err.message);
      reply = store.message(
        "agent",
        err.statusCode
          ? err.message
          : "The model could not be reached. Try again in a moment.",
        { failed: true },
      );
    }
    if (request.corrects) reply.corrects = true;
    await inTurn(jobKey(userId, fileId), async () => {
      // Just now, so the chat says already that they did not wait.
      if (job.stopped) return;
      const { messages } = await store.load(fileId, userId);
      await store.save(fileId, userId, [...messages, reply], false);
    });
    say();
  };

  /** The messages with one of them changed. */
  const patched = (messages, messageId, change) =>
    messages.map((m) => (m.id === messageId ? { ...m, ...change } : m));

  /** Saves a chat that waits for an answer, and starts to work on it. */
  const launch = async (userId, fileId, request, talk) => {
    await store.save(fileId, userId, talk, true);
    tell(userId, fileId);
    const key = jobKey(userId, fileId);
    const job = new Job(userId, fileId);
    jobs.set(key, job);
    const run = work(request, talk, job)
      .catch((err) => console.error("[files] agent", err.message))
      .finally(() => {
        active.delete(run);
        if (jobs.get(key) === job) jobs.delete(key);
      });
    job.run = run;
    active.add(run);
  };

  /**
   * Saves a request and starts to work on it.
   *
   * @param selection text the person has selected
   * @param content what the file says on their screen, for files that are not pages
   * @param files ids of other files to read along
   * @param suggest proposes changes instead of making them, in a page or a document
   * @param again takes the place of the last request, which failed or was stopped
   */
  const begin = async (
    userId,
    file,
    {
      message: said,
      selection,
      content: onScreen,
      files,
      agentId,
      suggest,
      again,
    },
  ) => {
    const text = String(said ?? "")
      .trim()
      .slice(0, MAX_ASK);
    if (!text) throw new FileError("Ask something first");
    const { messages, working } = await store.load(file.id, userId);
    if (working)
      throw new FileError("The agent is still working on the last request");
    // Before anything is saved, so that a wrong agent is refused right away.
    await personaOf(agentId, userId);
    const request = {
      agentId: agentId ? String(agentId) : null,
      selection: selection ? cut(String(selection), MAX_OTHER) : null,
      content: typeof onScreen === "string" ? onScreen : null,
      files: Array.isArray(files) ? files.map(String).slice(0, MAX_FILES) : [],
      suggests: Boolean(suggest) && canSuggest(file.kind),
    };
    const talk = [
      ...(again ? withoutLastTry(messages) : messages),
      store.message("user", text, {
        // To show what the question was about, and to ask it again.
        ...(request.agentId && { agentId: request.agentId }),
        ...(request.selection && {
          selection: request.selection.slice(0, MAX_SHOWN),
        }),
        ...(request.files.length && { files: request.files }),
      }),
    ];
    await launch(userId, file.id, request, talk);
  };

  return {
    async read(userId, fileId) {
      const { file } = await lookup.open(userId, fileId);
      const { messages, working } = await store.load(file.id, userId);
      return { messages: messages.map(shown), working };
    },

    /**
     * Starts the agent and returns at once. An answer can take longer than a
     * browser or load balancer keeps a request open, so it arrives as an event.
     *
     * @param asked see begin()
     */
    async ask(userId, fileId, asked) {
      const { file } = await lookup.open(userId, fileId);
      await inTurn(jobKey(userId, file.id), () => begin(userId, file, asked));
    },

    /** Stops waiting. Nothing the agent had in mind is carried out any more. */
    async stop(userId, fileId) {
      const { file } = await lookup.open(userId, fileId);
      const key = jobKey(userId, file.id);
      await inTurn(key, async () => {
        const job = jobs.get(key);
        if (job && !job.stop())
          throw new FileError(
            "It is changing the file right now. You can undo that in a moment",
            409,
          );
        await noteStopped(userId, file.id);
      });
      tell(userId, file.id);
    },

    async undo(userId, fileId, messageId) {
      const { file } = await lookup.open(userId, fileId, "editor");
      await inTurn(jobKey(userId, file.id), async () => {
        const { messages, working } = await store.load(file.id, userId);
        const found = messages.find((m) => m.id === messageId);
        if (!found || found.undone || !canUndo(found))
          throw new FileError("There is nothing to undo there");
        const { change, renamed } = found;
        if (change) await changes.undo(userId, file.id, change);
        // Unless someone gave it another name since.
        if (renamed && file.title === renamed.to)
          await tree.update(userId, file.id, { title: renamed.from });
        await store.save(
          file.id,
          userId,
          patched(messages, messageId, { undone: true }),
          working,
        );
      });
      tell(userId, file.id);
    },

    /**
     * The open editor carried out the steps of a message, or could not. When something
     * came out wrong, the agent has another look right away, see correcting.mjs. Not when
     * they have asked something else since, or said this before.
     *
     * @param content what the file says after it, when the agent may need it
     */
    async carriedOut(userId, fileId, messageId, { result, failed, content }) {
      const { file } = await lookup.open(userId, fileId, "editor");
      await inTurn(jobKey(userId, file.id), async () => {
        const { messages, working } = await store.load(file.id, userId);
        const found = messages.find((m) => m.id === messageId);
        if (!found?.operations) return;
        const said = String(result ?? "").slice(0, MAX_RESULT);
        const isNews =
          !working && found === messages.at(-1) && found.applied === undefined;
        const request =
          isNews && correctionOf(messages, { result: said, failed, content });
        const next = patched(messages, messageId, {
          result: said,
          applied: !failed,
          ...(request && { corrected: true }),
        });
        if (request) await launch(userId, file.id, request, next);
        else await store.save(file.id, userId, next, working);
      });
      tell(userId, file.id);
    },

    async clear(userId, fileId) {
      const { file } = await lookup.open(userId, fileId);
      const key = jobKey(userId, file.id);
      await inTurn(key, async () => {
        const job = jobs.get(key);
        if (job && !job.stop())
          throw new FileError("The agent is still changing the file", 409);
        await store.clear(file.id, userId);
      });
      tell(userId, file.id);
    },

    suggest: createWriting({ lookup, complete, now }),

    /** Someone was removed. Agents stop working for them, or finish the change they are
        in the middle of, and what they said to each other goes. */
    async forgetPerson(userId) {
      const theirs = [...jobs.values()].filter((job) => job.userId === userId);
      await Promise.all(theirs.filter((j) => !j.stop()).map((j) => j.run));
      await store.clearAll(userId);
    },

    /** Ends the work for people who may no longer see the file it is about. It used to go
        on, and they could follow what the agent wrote about it until it was done. */
    async recheck() {
      for (const job of [...jobs.values()]) {
        const { userId, fileId } = job;
        const parents = await lookup.withParents(fileId);
        const access = await lookup.accessTo(parents);
        if (parents.length > 0 && access.canSee(fileId)(userId)) continue;
        // For when they are let in again.
        if (job.shutOut() && parents.length > 0)
          await inTurn(jobKey(userId, fileId), () =>
            noteStopped(userId, fileId),
          );
      }
    },

    /** Work cut off by a restart is reported instead of spinning forever. */
    async start() {
      for (const { fileId, userId, messages } of await store.cutOff())
        await store.save(
          fileId,
          userId,
          [
            ...messages,
            store.message(
              "agent",
              "HQ restarted while I was working. Ask again.",
              { failed: true },
            ),
          ],
          false,
        );
    },
    /** Resolves when no agent is writing. */
    async idle() {
      while (active.size > 0) await Promise.all([...active]);
    },
  };
}
