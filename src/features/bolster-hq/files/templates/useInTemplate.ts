import { templateOf } from "../drive/tree";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";

/** Whether a file is a template or a part of one, for what offers "Me" and "Today" only
    there, see standIns.ts. */
export const useInTemplate = (file: HqFile) =>
  useFiles((s) => templateOf(s.files, file) !== null);
