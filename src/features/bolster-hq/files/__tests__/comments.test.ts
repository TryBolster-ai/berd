import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  dropDraft,
  giveBack,
  keepDraft,
  sendDraft,
  useDraft,
} from "../panels/comments/drafts";
import { onDevice } from "../onDevice";
import { nameBeing } from "../panels/comments/naming";
import {
  anchorFor,
  namedIn,
  placeIn,
  showsIn,
  threadsOf,
} from "../panels/comments/threads";
import {
  commentActions,
  commentsOf,
  keyOf,
  loadComments,
} from "../panels/comments/useComments";
import type { HqPerson } from "../../types";
import { useOpenFile } from "../screen/useOpenFile";
import type { FileComment, HqFile } from "../types";

const api = vi.hoisted(() => ({
  comments: vi.fn(),
  comment: vi.fn(),
  changeComment: vi.fn(),
  removeComment: vi.fn(),
}));
vi.mock("../api", () => ({ fileApi: api }));

const comment = (
  id: string,
  change: Partial<FileComment> = {},
): FileComment => ({
  id,
  threadId: id,
  authorId: "ana",
  body: id,
  anchor: null,
  createdAt: "2026-12-23T10:00:00Z",
  editedAt: null,
  resolvedBy: null,
  resolvedAt: null,
  ...change,
});

describe("threads", () => {
  const [one, two, three] = threadsOf([
    comment("1", { anchor: { quote: "May", at: 4 } }),
    comment("2", { body: "@ben look", resolvedAt: "2026-12-23T11:00:00Z" }),
    comment("3"),
    comment("1b", { threadId: "1", authorId: "ben" }),
    comment("lost", { threadId: "gone" }),
  ]);

  it("holds the answers, in the order they were written", () => {
    expect(one.replies.map((c) => c.id)).toEqual(["1b"]);
    expect([one.quote, two.quote]).toEqual(["May", null]);
  });

  it("are open, settled, or something to look at for me", () => {
    const ben = { id: "ben", handle: "@ben" };
    const shown = (filter: "open" | "mine" | "resolved") =>
      [one, two, three].filter((t) => showsIn(t, filter, ben)).map((t) => t.id);
    expect(shown("open")).toEqual(["1", "3"]);
    expect(shown("mine")).toEqual(["1"]);
    expect(shown("resolved")).toEqual(["2"]);
  });

  it("stay while someone writes an answer, unless they settled it themselves", () => {
    const by = (id: string) => ({
      ...two,
      first: { ...two.first, resolvedBy: id },
    });
    const ben = { id: "ben", handle: "@ben" };
    expect(showsIn(by("ana"), "open", ben, true)).toBe(true);
    expect(showsIn(by("ana"), "open", ben)).toBe(false);
    expect(showsIn(by("ben"), "open", ben, true)).toBe(false);
  });
});

describe("the text a comment is about", () => {
  it("is kept beside the place, and taken off again for the editor", () => {
    const kept = anchorFor({ text: "Total", anchor: { cell: "B4" } });
    expect(kept).toMatchObject({ quote: "Total", at: { cell: "B4" } });
    expect(placeIn(kept)).toEqual({ cell: "B4" });
  });

  it("stays as it is when the editor keeps the text itself", () => {
    const anchor = { quote: "May", at: { from: 1, to: 4 } };
    expect(anchorFor({ text: "May", anchor })).toEqual(anchor);
    expect(placeIn(anchor)).toBe(anchor);
  });

  it("is cut short", () => {
    expect(anchorFor({ text: "a".repeat(9_000), anchor: 1 }).quote.length).toBe(
      1_000,
    );
  });
});

describe("naming people", () => {
  it("knows a name that is being typed from an address", () => {
    expect(nameBeing("Hi @cl", 6)).toEqual({ query: "cl", from: 3 });
    expect(nameBeing("Hi @cl there", 6)).toEqual({ query: "cl", from: 3 });
    expect(nameBeing("mail ana@cl", 11)).toBeNull();
    expect(nameBeing("Hi @cl ", 7)).toBeNull();
  });

  it("finds each person once", () => {
    const people = ["ana", "ben"].map(
      (id) => ({ id, handle: `@${id}` }) as HqPerson,
    );
    expect(namedIn("@Ben, @ben and x@ana", people)).toEqual(["ben"]);
  });
});

describe("words that were not sent", () => {
  const file = { id: "f", title: "Plan" } as HqFile;
  const draft = (key: string) => renderHook(() => useDraft(key)).result.current;
  const words = { text: "First", on: null, problem: "Offline" };

  it("come back in front of what was written since", () => {
    keepDraft("f", { text: "Second", on: null, problem: null });
    giveBack(file, "f", words);
    expect(draft("f")).toMatchObject({
      text: "First\n\nSecond",
      problem: "Offline",
    });
    dropDraft("f");
    expect(draft("f")).toBeUndefined();
  });

  it("are sent as the same comment again, and as another one when changed", async () => {
    const asked: string[] = [];
    const fails = async (_text: string, sentAs: string) => {
      asked.push(sentAs);
      throw new Error("Offline");
    };
    const send = async () => {
      const { text, on, sentAs } = draft("f") ?? { text: "First", on: null };
      await sendDraft(file, "f", { text, on, sentAs }, fails);
    };
    await send();
    await send();
    expect(asked[1]).toBe(asked[0]);
    // Typing in the box keeps the words without what they were sent as.
    keepDraft("f", { text: "First!", on: null, problem: null });
    await send();
    expect(asked[2]).not.toBe(asked[0]);
    // More words were in the box by the time these came back.
    keepDraft("f", { text: "Second", on: null, problem: null });
    giveBack(file, "f", { ...words, sentAs: asked[2] });
    expect(draft("f")?.sentAs).toBeUndefined();
    dropDraft("f");
  });

  it("are said to be there when their box is not on screen", () => {
    const said = vi.spyOn(toast, "error");
    useOpenFile.setState({ fileId: "f", panel: "comments" });
    giveBack(file, "f", words);
    expect(said).not.toHaveBeenCalled();
    useOpenFile.setState({ fileId: "other" });
    giveBack(file, "f", words);
    expect(said).toHaveBeenCalledOnce();
  });
});

describe("words that were not sent when HQ was closed", () => {
  const onThisDevice = onDevice("comment");
  beforeEach(() => localStorage.clear());
  const file = { id: "p", title: "Plan" } as HqFile;
  const text = (key: string) =>
    JSON.parse(onThisDevice.get(key) ?? "null")?.text;

  it("are in their box again", () => {
    const draft = { text: "Half a", on: null, problem: null };
    onThisDevice.set("later", JSON.stringify(draft));
    const { result } = renderHook(() => useDraft("later"));
    expect(result.current).toEqual(draft);
    act(() => dropDraft("later"));
    expect(onThisDevice.list()).toEqual([]);
  });

  it("stay on this device until HQ has them", async () => {
    let arrive = () => {};
    const send = () =>
      new Promise<void>((resolve) => {
        arrive = resolve;
      });
    const sent = sendDraft(file, "p", { text: "All of it", on: null }, send);
    expect(text("p")).toBe("All of it");
    arrive();
    await sent;
    expect(onThisDevice.list()).toEqual([]);
  });
});

describe("changes to comments", () => {
  const shown = () => commentsOf("f")?.map((c) => c.body);
  beforeEach(async () => {
    vi.resetAllMocks();
    api.comments.mockResolvedValue([comment("1"), comment("2")]);
    await loadComments("f");
  });

  it("show at once, and as the server has them after", async () => {
    let answer = (_: { id: string }) => {};
    api.comment.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const adding = commentActions.add("f", "New", {});
    expect(shown()).toEqual(["1", "2", "New"]);
    const unsent = commentsOf("f")?.at(-1)?.id ?? "";
    // Someone else's change arrives in between and must not take it away.
    await loadComments("f");
    expect(shown()).toEqual(["1", "2", "New"]);
    api.comments.mockResolvedValue([comment("1"), comment("com-3")]);
    answer({ id: "com-3" });
    expect(await adding).toBe("com-3");
    expect(shown()).toEqual(["1", "com-3"]);
    // Its card stays the same one, with the keyboard on it.
    expect(unsent).not.toBe("com-3");
    expect(keyOf("com-3")).toBe(unsent);
  });

  it("are taken back when the server refuses, also when it cannot be reached", async () => {
    api.removeComment.mockRejectedValue(new Error("No"));
    api.comments.mockRejectedValue(new Error("Offline"));
    const removing = commentActions.remove("f", comment("1"));
    expect(shown()).toEqual(["2"]);
    await expect(removing).rejects.toThrow("No");
    expect(shown()).toEqual(["1", "2"]);
  });

  it("fail one by one, without taking back another that is on its way", async () => {
    const refuse: ((err: Error) => void)[] = [];
    api.comment.mockImplementation(
      () => new Promise((_, reject) => refuse.push(reject)),
    );
    const sent = ["A", "B"].map((text) => commentActions.add("f", text, {}));
    expect(shown()).toEqual(["1", "2", "A", "B"]);
    for (const [i, left] of [
      ["1", "2", "B"],
      ["1", "2"],
    ].entries()) {
      refuse[i](new Error("Offline"));
      await expect(sent[i]).rejects.toThrow("Offline");
      expect(shown()).toEqual(left);
    }
  });

  it("show once when they were there already, and only the answer was lost", async () => {
    api.comments.mockResolvedValue([comment("com-3", { body: "New" })]);
    await loadComments("f");
    let answer = (_: { id: string }) => {};
    api.comment.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const lists: ((list: FileComment[]) => void)[] = [];
    api.comments.mockReturnValue(new Promise((r) => lists.push(r)));
    const adding = commentActions.add("f", "New", { key: "same" });
    answer({ id: "com-3" });
    // Before the next list is there.
    await vi.waitFor(() => expect(shown()).toEqual(["New"]));
    for (const list of lists) list([comment("com-3", { body: "New" })]);
    await adding;
  });

  it("are not undone by a list that was asked for before them", async () => {
    let old = (_: FileComment[]) => {};
    api.comments.mockReturnValueOnce(
      new Promise((resolve) => {
        old = resolve;
      }),
    );
    const loading = loadComments("f");
    await Promise.resolve();
    api.comment.mockResolvedValue({ id: "com-3" });
    const list = [
      comment("1"),
      comment("2"),
      comment("com-3", { body: "New" }),
    ];
    api.comments.mockResolvedValue(list);
    const adding = commentActions.add("f", "New", {});
    await Promise.resolve();
    old([comment("1"), comment("2")]);
    await Promise.resolve();
    expect(shown()).toEqual(["1", "2", "New"]);
    await Promise.all([loading, adding]);
    expect(shown()).toEqual(["1", "2", "New"]);
  });

  it("open a settled thread with an answer", async () => {
    api.comments.mockResolvedValue([
      comment("1", { resolvedAt: "2026-12-23T11:00:00Z" }),
    ]);
    await loadComments("f");
    api.comment.mockReturnValue(new Promise(() => {}));
    void commentActions.add("f", "Wait", { threadId: "1" });
    expect(threadsOf(commentsOf("f") ?? [])[0]).toMatchObject({
      resolved: false,
      replies: [{ body: "Wait" }],
    });
  });
});
