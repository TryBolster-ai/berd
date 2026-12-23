import type { HqFile } from "../types";

/** Whether other files are made from this one. In a database it is what new rows can
    start from, and anywhere else a template for the whole of HQ. The same as in
    server/files/templates/marker.mjs. */
export const isTemplate = (file: Pick<HqFile, "props">) =>
  Boolean(file.props?.template);
