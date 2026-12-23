import crypto from "node:crypto";
import { atLeast } from "../access.mjs";
import { FileError } from "../errors.mjs";
import { readAnswer } from "./answer.mjs";
import { talkOf } from "./chatStore.mjs";
import {
  asSuggestions,
  checkOperations,
  guideFor,
  hasSteps,
} from "./operations.mjs";
import { createProgress } from "./progress.mjs";
import { requestPrompt, systemPrompt } from "./prompt.mjs";
import { offerTemplates, startFrom } from "./starting.mjs";

const TURNS = 14;
export const MAX_TOKENS = 32_000;
/* Looking things up and correcting mistakes both take a round. */
const MAX_ROUNDS = 7;
const MAX_MISTAKES = 3;

/* The time is in the id, because a suggestion has nowhere else to keep it. The editor
   makes them the same way: see suggesting/piece.ts. */
const newSuggestionId = () =>
  `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

/** How the agent can change a file, or why it cannot. */
const editsFor = (file, role) => {
  if (!atLeast(role, "editor"))
    return atLeast(role, "commenter") ? "comment only" : "look only";
  if (file.kind === "page" || file.kind === "text") return file.kind;
  return hasSteps(file.kind) ? "operations" : "not this kind";
};
const MAY_CHANGE = ["page", "text", "operations"];

const wantsChange = (reply) =>
  Boolean(
    reply.operations ||
      reply.title ||
      reply.rewrite !== null ||
      reply.blocks.length ||
      reply.swaps.length,
  );

/**
 * Asks a model until it has an answer that could be carried out, and carries it out.
 * A mistake goes back to the model with what was wrong, so the person never sees it.
 */
export function createAnswering({
  db,
  lookup,
  tree,
  reading,
  changes,
  templates,
  complete,
  personaOf,
  now,
}) {
  const nameOf = async (userId) =>
    (await db.queryOne("SELECT name FROM users WHERE id = ?", [userId]))?.name;

  /** Throws when an answer may not or cannot be carried out. */
  const check = (file, reply, { edits, whole, suggestion }) => {
    if (!wantsChange(reply)) return;
    if (!MAY_CHANGE.includes(edits))
      throw new FileError("This file cannot be changed here, so only answer");
    if (reply.rewrite !== null && !whole)
      throw new FileError(
        "You did not see the end of this file, so <rewrite> would delete it. Change only parts",
      );
    if (suggestion && reply.title)
      throw new FileError(
        "A new name cannot be suggested. Leave out <title> and say it in the reply",
      );
    if (reply.operations) checkOperations(file.kind, reply.operations);
  };

  /** Returns the old and the new name, to undo it. Null when it stays the same.
      @param title the one it had until now */
  const rename = async (userId, { id, title: from }, title) => {
    if (!title) return null;
    await tree.update(userId, id, { title });
    const { title: to } = (await lookup.open(userId, id)).file;
    return from === to ? null : { from, to };
  };

  /** @param begun gets the `change` that a template made, see starting.mjs */
  const goOn = async (userId, fileId, request, earlier, job, tell, begun) => {
    const persona = await personaOf(request.agentId, userId);
    const name = await nameOf(userId);
    const others = await Promise.all(
      request.files.map((id) => reading.readOther(userId, id)),
    );
    const talk = talkOf(earlier.slice(-TURNS));
    // What it can take addresses from. Not its own answers, see shared/outside.mjs.
    const given = [
      request.selection,
      ...others.map((o) => o.text),
      ...earlier.filter((m) => m.role === "user").map((m) => m.text),
    ];
    /* In a page the changes carry this. A document's editor marks them by itself, once
       the steps ask for it. */
    const suggestion = request.suggests
      ? { id: newSuggestionId(), user: `agent:${userId}` }
      : null;
    let notes = request.notes ?? "";
    let mistakes = 0;
    for (let round = 1; round <= MAX_ROUNDS; round += 1) {
      // Read again every time, as people go on typing.
      const { file, role } = await lookup.open(userId, fileId);
      const edits = editsFor(file, role);
      const { seen, text, whole } = await reading.open(
        userId,
        file,
        request.content,
      );
      const offered = begun.change
        ? ""
        : await offerTemplates(templates, userId, { seen, edits, suggestion });
      job.goOn();
      const progress = createProgress(tell);
      const result = await complete({
        userId,
        agentId: request.agentId || "file-editor",
        systemPrompt: systemPrompt({
          persona,
          kind: file.kind,
          edits,
          guide: guideFor(file.kind, request.suggests),
          suggests: request.suggests,
        }),
        prompt: requestPrompt({
          today: now().slice(0, 10),
          name,
          title: file.title,
          text,
          templates: offered,
          others: others.map((o) => o.text),
          selection: request.selection,
          talk,
          notes,
        }),
        maxTokens: MAX_TOKENS,
        onChunk: (part) => {
          job.goOn();
          progress(part);
        },
      });
      job.goOn();
      if (!result.live) throw new FileError(result.reason);
      let reply;
      let change;
      try {
        reply = readAnswer(result.text ?? "");
        if (reply.look.length > 0 && !reply.reply) {
          const found = await reading.lookUp(userId, reply.look, (doing) =>
            tell({ doing }),
          );
          given.push(found);
          notes += `\n\n${found}`;
          continue;
        }
        if (reply.start) {
          const chosen = { id: reply.start, offered };
          // Not to be stopped from here on, or it would be left half done.
          job.beginChange();
          tell({ doing: "Starting from a template" });
          begun.title = file.title;
          begun.change = await startFrom(templates, userId, file, chosen);
          notes +=
            "\n\nYou started from a template. The page above is what it made of it. Now fill it in, in one answer.";
          continue;
        }
        if (reply.operations && request.suggests)
          reply.operations = asSuggestions(reply.operations);
        check(file, reply, { edits, whole, suggestion });
        job.beginChange();
        change = await changes.apply(userId, file, reply, {
          seen,
          given: [text, ...given].join("\n"),
          suggest: suggestion,
        });
      } catch (err) {
        if (!err.statusCode) throw err;
        job.changeFailed();
        mistakes += 1;
        // What was wrong is written for the model and would tell a person nothing.
        if (mistakes === MAX_MISTAKES)
          throw new FileError(
            "I could not get this right, so nothing was changed. Try again, or ask for a smaller part.",
          );
        notes += `\n\nYour last answer:\n${result.text}\n\nIt could not be carried out: ${err.message}. Nothing was changed. The file above is as it is now. Send the whole answer again with this fixed, without mentioning the mistake.`;
        continue;
      }
      // Not part of what is tried again: that would make the changes a second time.
      const renamed = await rename(
        userId,
        { ...file, title: begun.title ?? file.title },
        reply.title,
      );
      return {
        text: reply.reply,
        // One step for the person, also to undo.
        change: begun.change
          ? { ...begun.change, after: change?.after ?? begun.change.after }
          : change,
        // For their open editor to carry out, unless HQ just did.
        operations: change || begun.change ? null : reply.operations,
        ...(renamed && { renamed }),
        ...(change && suggestion && { suggestion: suggestion.id }),
      };
    }
    throw new FileError("I looked at many files and could not find an answer");
  };

  /**
   * @param request what was asked, see begin() in chat.mjs. With `notes` it is about
   *   an answer that came out wrong, see correcting.mjs
   * @param earlier the conversation, with this request at its end
   * @param tell gets `{ writing, doing }` while it goes on
   */
  return async function answer(userId, fileId, ...rest) {
    const begun = { change: null, title: null };
    try {
      return await goOn(userId, fileId, ...rest, begun);
    } catch (err) {
      // It says that nothing was changed, so the template goes too.
      if (begun.change)
        await changes
          .undo(userId, fileId, begun.change)
          .catch((e) => console.error("[files] agent", e.message));
      throw err;
    }
  };
}
