import type { FileNotice } from "../../types";

/** What happened, around the title of the file: "asks to open" Pay. */
export function deedIn(notice: FileNotice): { before: string; after?: string } {
  switch (notice.kind) {
    case "shared":
      return notice.detail.owner
        ? { before: "made you the owner of" }
        : { before: "shared", after: "with you" };
    case "request":
      return { before: notice.readAt ? "asked to open" : "asks to open" };
    case "comment":
      return { before: "commented on" };
    case "mention":
      return {
        before: notice.detail.threadId
          ? "named you in a comment on"
          : "named you in",
      };
  }
}

/** Their own words, when there are any. */
export const quoteIn = ({ detail }: FileNotice) =>
  (detail.message ?? detail.text ?? "").trim() || null;
