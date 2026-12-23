import os from "node:os";

/** How many bytes of memory HQ has. In a container that is what the container gets, and
    HQ is stopped when it takes more. The live one has 2 GB. */
export const MEMORY_LIMIT = Math.min(
  os.totalmem(),
  // Nothing, or more than any computer has, where there is no such limit.
  process.constrainedMemory() || Number.POSITIVE_INFINITY,
);
