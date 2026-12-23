import {
  emptyPage,
  isEmptyPage,
  pageToMarkdown,
} from "../../shared/page/format.mjs";
import { FileError } from "../errors.mjs";
import { applyEdits, editsBetween } from "./blockEdits.mjs";
import { createDatabaseWork } from "./databaseWork.mjs";
import { writtenPage } from "./written.mjs";

/* Carries out what the agent decided. Every request is one entry in the file's
   history, and undoing it leaves alone what people wrote since. */

const blocksOf = (doc) => doc.content ?? [];

/** The page as the model sees it, with a number before each block. What someone
    proposes to remove is left out, but still counts. */
export const numbered = (doc) =>
  blocksOf(doc)
    .map(
      (b, i) => `[${i + 1}] ${pageToMarkdown({ type: "doc", content: [b] })}`,
    )
    .join("\n\n");

export function createChanges({
  pages,
  content,
  versions,
  lookup,
  databases,
  templates,
}) {
  const databaseWork = createDatabaseWork({ databases });

  const swapText = (text, { swaps, rewrite }) => {
    if (rewrite !== null) return rewrite;
    let out = text;
    for (const s of swaps) {
      const parts = out.split(s.old);
      if (parts.length !== 2)
        throw new FileError(
          parts.length === 1
            ? `This <old> is not in the file: ${s.old.slice(0, 80)}`
            : `This <old> is in the file ${parts.length - 1} times, add more around it: ${s.old.slice(0, 80)}`,
        );
      out = parts.join(s.new);
    }
    return out;
  };

  const inPage = async (userId, file, answer, { seen, given, suggest }) => {
    const whole =
      answer.rewrite === null ? null : await writtenPage(answer.rewrite, given);
    const edits = await Promise.all(
      answer.blocks.map(async ({ from, to, markdown }) => ({
        from,
        to,
        content:
          markdown === null ? [] : blocksOf(await writtenPage(markdown, given)),
      })),
    );
    return pages.replace(
      userId,
      file.id,
      (now) => {
        if (whole) return whole;
        const old = blocksOf(now);
        // Writing on an empty page leaves no empty lines behind.
        if (isEmptyPage(now) && edits.every((e) => e.from === e.to))
          return { ...now, content: edits.flatMap((e) => e.content) };
        const next = applyEdits(old, edits, blocksOf(seen));
        return next.length ? { ...now, content: next } : emptyPage();
      },
      { kind: "agent" },
      { suggest },
    );
  };

  const inText = async (userId, file, answer) => {
    const { data, file: now } = await content.read(userId, file.id);
    const text = swapText(data.toString("utf8"), answer);
    const saved = await content.save(userId, file.id, Buffer.from(text), {
      rev: now.rev,
      kind: "agent",
    });
    return { before: now.version_id, after: saved.versionId };
  };

  return {
    /**
     * @param seen what the answer is about, as the agent saw it: a page, or the ids of
     *   the rows of a database
     * @param given everything the agent was given to read
     * @param suggest `{ id, user }` to propose the changes, in a page
     * @returns null when the answer changes nothing in the file
     */
    async apply(userId, file, answer, { seen, given, suggest = null }) {
      const inDatabase = file.kind === "database" && answer.operations;
      const changes =
        inDatabase ||
        answer.rewrite !== null ||
        answer.blocks.length ||
        answer.swaps.length;
      if (!changes) return null;
      // A model can take minutes, and access may have been taken away since it began.
      await lookup.open(userId, file.id, "editor");
      if (file.kind === "page")
        return inPage(userId, file, answer, { seen, given, suggest });
      if (file.kind === "text") return inText(userId, file, answer);
      if (inDatabase)
        return {
          steps: await databaseWork.carryOut(
            userId,
            file.id,
            answer.operations,
            seen,
          ),
        };
      throw new FileError(
        "This kind of file is changed with <operations> and nothing else",
      );
    },

    /** Takes back one change of the agent and keeps everything since.
        @param started what the page got when it began with a template */
    async undo(userId, fileId, { before, after, steps, started }) {
      const { file } = await lookup.open(userId, fileId, "editor");
      if (steps) return databaseWork.undo(userId, file.id, steps);
      const then = await versions.read(file, before);
      if (file.kind !== "page") {
        if (file.version_id !== after)
          throw new FileError(
            "The file was changed since. Go back to an earlier version in its history instead",
            409,
          );
        return content.restore(userId, file.id, before);
      }
      const was = blocksOf(JSON.parse(then.doc));
      const made = blocksOf(JSON.parse((await versions.read(file, after)).doc));
      await pages.replace(
        userId,
        file.id,
        (now) => ({
          ...now,
          content: applyEdits(blocksOf(now), editsBetween(made, was), made),
        }),
        { kind: "restore", restoredFrom: before },
      );
      if (started) await templates.takeBack(userId, file.id, started);
    },
  };
}
