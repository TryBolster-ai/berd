import type { HqFile } from "@/features/bolster-hq/files/types";

/** A file on its way into the page. Only the one who uploads it sees this. */
export interface Upload {
  id: string;
  data: File;
  isPicture: boolean;
  /** How far it is, from 0 to 1. */
  part: number;
  state: "waiting" | "sending" | "failed";
  problem: string | null;
}

/** The block for a file. Pictures are pictures, and all others are a file block, which
    plays video and sound. */
export const blockFor = (file: HqFile) =>
  file.kind === "image"
    ? { type: "image", attrs: { src: `hq-file:${file.id}` } }
    : {
        type: "fileBlock",
        attrs: {
          id: file.id,
          view: ["video", "audio"].includes(file.kind) ? "preview" : "card",
        },
      };
