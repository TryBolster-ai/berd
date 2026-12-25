import { RUNS_BY_ITSELF } from "@hq-shared/products/files.mjs";
import type { FileLike } from "@/shared/api/git";
import { RunsByItself } from "./failure";
import { isHuskysOwn } from "./huskysOwn";
import { changeWork, type LocalWork, workOn } from "./localWork";
import { besideAnswers } from "./ownAnswers";
import { filesLike } from "./workFolder";

/* An agent reads the settings of the folder it begins in, and some of those are commands
   that it runs at once. How much it asks does not matter for them: Claude Code ran one before
   the first word reached it, also when it was set to ask before each step. Somebody else may
   have written them, or an agent that read what a customer sent. So the person sees them
   before an agent starts there.

   That goes for everything that lies in the folder, also what the project ignores. Such a
   file used to be left out because none comes with a branch. But the agent before this one
   can have written it, and nobody would ever have seen it: it is not among the changes, and
   it is never sent.

   The person is asked once for each version of a file. Whatever they said yes to is kept
   with the change (`agreedTo`), so the same is never asked twice, however often an agent
   starts there. What tools write all the time and what never runs is not asked about at
   all, because a question that comes every day is answered without reading.

   What an agent writes while it runs is its own until the next start. */

/** Writes that something is at work, with another number each time. */
const LOCK = /(^|\/)\.claude\/scheduled_tasks\.lock$/;

const isWorthAsking = (file: FileLike) =>
  !file.isDeleted && !LOCK.test(file.path) && !isHuskysOwn(file);

/** What tells one version of a file from another, short enough to keep. */
async function versionOf({ path, id }: FileLike): Promise<string> {
  const version = JSON.stringify([path, id]);
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(version),
  );
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Keeps that the person saw exactly these. Whatever is in the folder by now and was not on
    the page is asked about again. */
export async function agreeTo(changeId: string, seen: FileLike[]) {
  const versions = await Promise.all(seen.map(versionOf));
  const before = workOn(changeId)?.agreedTo ?? [];
  changeWork(changeId, { agreedTo: [...before, ...versions] });
}

/** The files that nobody looked at yet, as they were at this moment: their `id` is what
    `agreeTo` keeps, whatever becomes of them while the person reads.

    What is the same in the newest code is not among them: that was merged, and runs in the
    person's own copy too. "The newest code" is the last of it that the change took in, so it
    moves on when the agent merges more of it. That is meant: what comes that way was merged
    as well, and to compare with the commit the change began with would ask about everything
    that others merged since.

    An agent that may run any command can move `origin/main` in its folder, and what it
    committed counts as merged then. That is left open, because such an agent needs no file to
    run something. */
export async function unseenIn(work: LocalWork): Promise<FileLike[]> {
  const found = (await filesLike(work, RUNS_BY_ITSELF)).filter(isWorthAsking);
  const files = (
    await Promise.all(found.map((file) => besideAnswers(work.folder, file)))
  ).filter((file) => file !== null);
  const versions = await Promise.all(files.map(versionOf));
  return files.filter((_, i) => !work.agreedTo?.includes(versions[i]));
}

/** Throws `RunsByItself` with them, if there are any. */
export async function mustBeLookedAt(work: LocalWork): Promise<void> {
  const unseen = await unseenIn(work);
  if (unseen.length) throw new RunsByItself(unseen);
}
