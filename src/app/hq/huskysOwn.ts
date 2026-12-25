import type { FileLike } from "@/shared/api/git";

/* Husky, which many projects run their Git hooks with, makes a dozen scripts anew in
   `.husky/_` with every install of the project's packages. They only call the project's own
   scripts next to that folder, which are asked about. Nobody has to read them for each
   change.

   They are told by what stands in them. It used to go by the folder alone, but Git runs
   whatever hook lies there, also one that an agent wrote. */

const FOLDER = /(^|\/)\.husky\/_\/[^/]+$/;
/** Git's names for what husky 9.0.11 to 9.1.7 and 8.0.1 to 8.0.3 write there. What another
    version writes differently is asked about, once for each change. */
const CONTENTS = new Set([
  // .gitignore
  "f59ec20aabf5842d237244ece8c81ab184faeac1",
  // Each hook. It calls "h"
  "16aae78f5bad9747866aa725e818ddd311852932",
  "21c69a40a32896847cf6a81a6514a8b27700550d",
  // "h", which calls the project's script of the same name
  "bf7c8964081d7b5bf726888b67ad93b7586d022c",
  "facf66f954531409ea2163c4c6433249465628bf",
  "8edf346db8454695cfc83485eeed2cd70abd1630",
  "86bd0ba5fb984c3ba71e9d4a000100674ddc54bb",
  // husky.sh, for scripts from before version 9
  "f9d0637909f0c3c1739efe09faba797aacb55d29",
  "a8214fb25a0861fda86eecdbd4f1bba8a9075d2c",
  "cb27f061ca70f68fa9888b992d42fa44994bbf8f",
  "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391",
  "cec959a6b9d8411f64b2c54b1cef4c9a32f7924a",
]);

export const isHuskysOwn = ({ path, id }: FileLike) =>
  FOLDER.test(path) && CONTENTS.has(id);
