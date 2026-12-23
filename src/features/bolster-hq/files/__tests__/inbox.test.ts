import { describe, expect, it } from "vitest";
import { deedIn, quoteIn } from "../panels/inbox/noticeWords";
import { isWaiting, itemsOf } from "../panels/inbox/useInbox";
import type { FileNotice, HqFile } from "../types";

const notice = (change: Partial<FileNotice>): FileNotice => ({
  id: "n",
  fileId: "plan",
  kind: "comment",
  fromId: "ben",
  detail: {},
  createdAt: "2026-12-23T10:00:00Z",
  readAt: null,
  ...change,
});

describe("the inbox", () => {
  it("leaves out a file that is not in their list", () => {
    const files = { plan: { id: "plan" } as HqFile };
    expect(
      itemsOf([notice({}), notice({ id: "m", fileId: "secret" })], files).map(
        (i) => i.notice.id,
      ),
    ).toEqual(["n"]);
  });

  it("waits only for the answer to a request", () => {
    expect(isWaiting(notice({}))).toBe(false);
    expect(isWaiting(notice({ kind: "request" }))).toBe(true);
    expect(
      isWaiting(notice({ kind: "request", readAt: "2026-12-23T11:00:00Z" })),
    ).toBe(false);
  });

  it("says what happened and quotes what they wrote", () => {
    const named = (detail: FileNotice["detail"]) =>
      deedIn(notice({ kind: "mention", detail })).before;
    expect(named({ blockId: "b" })).toBe("named you in");
    expect(named({ threadId: "t" })).toBe("named you in a comment on");
    expect(quoteIn(notice({ detail: { message: " " } }))).toBeNull();
    expect(quoteIn(notice({ detail: { text: "Hi" } }))).toBe("Hi");
  });
});
