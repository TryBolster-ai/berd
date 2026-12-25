import { KEY, SECRET, SECRET_EXAMPLE } from "@hq-shared/products/files.mjs";
import type { FileChange } from "@/shared/api/git";

/* HQ's server refuses a change with a key in it too, but only once it can read the branch.
   In a public repo so can everybody else by then. So the same rule holds here before
   anything leaves the computer. */

/** The first file in which a change adds a password or key, or null. One that was there
    before is not this change's doing. Files that Git shows no lines of, such as pictures and
    very large ones, are not looked through. */
export const leakIn = (files: FileChange[]): string | null =>
  files.find(({ patch }) =>
    patch.split("\n").some((line) => line.startsWith("+") && KEY.test(line)),
  )?.path ?? null;

/** Files that mostly hold passwords, going by their name. Many a one is harmless, so a
    person looks at them and decides. Also those that Git shows no lines of, such as a
    signing certificate: they used to be left out, because it counts no lines in them
    either. One that is taken away gives nothing away. */
export const oftenSecret = (files: FileChange[]): string[] =>
  files
    .filter(
      ({ path, isDeleted }) =>
        !isDeleted && SECRET.test(path) && !SECRET_EXAMPLE.test(path),
    )
    .map(({ path }) => path);
