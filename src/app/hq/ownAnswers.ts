import type { FileLike } from "@/shared/api/git";
import { readTextFile } from "@/shared/api/system";

/* Claude Code writes down in the folder what the person said yes or no to for good ("Always
   allow"). That file can also hold commands that run by themselves, so it has to be looked
   at. But an answer runs nothing, and there is a new one every few minutes. Somebody who is
   asked about their own answers at each start presses yes without reading, and then does so
   too when it matters. So answers are left out of the question, and anything else in the
   file is asked about as in any other.

   Where Git keeps the file, the answers in it can be somebody else's, who allowed the agent
   more than this person would. So there the person is asked once, whatever is in it, and
   after that again only for what is no answer. Each new answer used to be a new question.

   Nobody hears of an answer that an agent wrote itself, nor of one that somebody else adds on
   the branch after the person agreed to the file. Both look like one of the person's own.
   They let the next agent do more without asking, but run nothing. */

const FILE = /(^|\/)\.claude\/settings\.local\.json$/;
/** What Claude Code keeps an answer under, all in "permissions". */
const ANSWERS = ["allow", "ask", "deny", "additionalDirectories"];

/**
 * A file as it counts for the question: with an `id` that stays the same when only answers
 * are added. null when it is nothing but the person's own answers.
 *
 * Any other file comes back as it is, and so does one that cannot be read, which is asked
 * about as a whole then.
 */
export async function besideAnswers(
  folder: string,
  file: FileLike,
): Promise<FileLike | null> {
  if (!FILE.test(file.path)) return file;
  // The lines that Git shows of a file it keeps are only those around a change.
  const beside = await readTextFile(`${folder}/${file.path}`)
    .then(({ contents }) => withoutAnswers(JSON.parse(contents)))
    .catch(() => null);
  if (!beside) return file;
  const isOnlyAnswers = !Object.keys(beside).length;
  if (isOnlyAnswers && file.isUntracked) return null;
  return { ...file, id: `beside answers: ${JSON.stringify(beside)}` };
}

function withoutAnswers(settings: unknown): Record<string, unknown> | null {
  if (!isRecord(settings)) return null;
  const { permissions = {}, ...others } = settings;
  if (!isRecord(permissions)) return null;
  const more = Object.entries(permissions).filter(
    ([key]) => !ANSWERS.includes(key),
  );
  if (more.length) others.permissions = Object.fromEntries(more);
  return others;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
