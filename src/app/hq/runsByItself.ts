import { RUNS_BY_ITSELF } from "@hq-shared/products/files.mjs";
import type { FileChange } from "@/shared/api/git";
import { RunsByItself } from "./failure";
import { changeWork, type LocalWork, workOn } from "./localWork";
import { changesIn } from "./workFolder";

/* An agent reads the settings of the folder it begins in, and some of those are commands
   that it runs at once. How much it asks does not matter for them: Claude Code ran one before
   the first word reached it, also when it was set to ask before each step. Somebody else may
   have written them, or an agent that read what a customer sent. So the person sees them
   before an agent starts there.

   Two things are not covered. Files that Git ignores are not shown: none of those comes with
   a branch, so only an agent on this very computer can have written one. And picking another
   agent in the middle of a conversation is the chat's own doing, which does not ask here. */

/** What tells one version of a file from another, short enough to keep. Of a file that Git
    shows no lines of, only the numbers are known. */
export async function versionOf(file: FileChange): Promise<string> {
  const { path, added, removed, patch } = file;
  const version = JSON.stringify([path, added, removed, patch]);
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
export async function agreeTo(changeId: string, seen: FileChange[]) {
  const versions = await Promise.all(seen.map(versionOf));
  const before = workOn(changeId)?.agreedTo ?? [];
  changeWork(changeId, { agreedTo: [...before, ...versions] });
}

/** Throws `RunsByItself` with the files that nobody looked at yet, if there are any. What is
    the same in the newest code is not among them: that was merged, and runs in the person's
    own copy too. */
export async function mustBeLookedAt(
  work: LocalWork,
  baseBranch: string,
): Promise<void> {
  const files = (await changesIn(work, baseBranch)).filter(
    ({ path, isDeleted }) => !isDeleted && RUNS_BY_ITSELF.test(path),
  );
  const versions = await Promise.all(files.map(versionOf));
  const unseen = files.filter((_, i) => !work.agreedTo?.includes(versions[i]));
  if (unseen.length) throw new RunsByItself(unseen);
}
