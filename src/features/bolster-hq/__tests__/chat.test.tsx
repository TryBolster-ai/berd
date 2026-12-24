import { getSchema } from "@tiptap/core";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addFiles, discardEdit, readDraft, writeDraft } from "../chat/drafts";
import { isEmojiOnly } from "../chat/emoji";
import { messageNodes } from "../chat/editor";
import { joinFiles, splitFiles } from "../chat/files";
import { toWebAddress } from "../chat/LinkDialog";
import { MessageText } from "../chat/MessageText";
import { mentionedAgents } from "../chat/mentionPattern";
import { plainText } from "../chat/plainText";
import { readMarkdown, writeMarkdown } from "../chat/markdown";
import { searchMentions } from "../chat/mentions";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

const schema = getSchema(messageNodes);
const tokens = new Set(["@coder", "#general"]);
const node = (markdown: string) =>
  schema.nodeFromJSON(readMarkdown(markdown, tokens));
const roundTrip = (markdown: string) =>
  writeMarkdown(node(markdown), schema, tokens);

describe("the message box's Markdown", () => {
  it.each([
    "Hello",
    "One line\nand another",
    "A gap\n\nbelow",
    "**Bold**, *italic*, ~~gone~~ and `code`",
    "***Both***",
    "Hi @coder, see #general",
    "- one\n- two\n  - inside\n- three",
    "3. three\n4. four",
    "Text\n\n- one\n- two\n\nMore text",
    "> Quoted\n> twice\n\nReply",
    "```ts\nconst a = `x`;\n\n  indented\n```",
    "[the plan](https://example.com/a_b)",
    "https://example.com/a_b*c",
    "> ```\n> code\n> ```\n\nAfter",
    "1. Run\n\n   ```\n   ls\n   ```\n2. Then this",
    "[WIP] fix a_b, 2*3 and snake_case_name",
    "5 < 6 & 7 > 2",
  ])("keeps %j as it is", (markdown) => {
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it.each([
    "**not bold**",
    "- not a list",
    "1. not a list",
    "# not a title",
    "> not a quote",
    "`not code`",
    "~~kept~~",
    "[a](https://b.test)",
    "&lt;",
    "a\n===",
    "```",
    "see https://x.test/?a=1&b=2",
    "(https://x.test/~joe/*)",
    "allow https://*.example.com/*",
    "http://a_b/*x*/",
    "1) first",
    "1.",
    "+",
    "\tone\n\n\t\ttwo",
    "one\n- two",
    "one\n1. two",
    "one\n# two",
    "one\n> two",
    "one\n---",
    "---",
    "[x]: https://b.test",
    "[^1]: a note",
    "![pic](https://b.test/a.png)",
    "    four spaces",
    "one\n\\two",
  ])("sends %j as the words that were typed", (typed) => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: typed.split("\n").map((text) => ({
        type: "paragraph",
        content: text ? [{ type: "text", text }] : [],
      })),
    });
    const markdown = writeMarkdown(doc, schema, tokens);
    const { container } = render(<MessageText text={markdown} />);
    expect(container.textContent?.replace(/\s+/g, " ")).toBe(
      typed.replace(/\s+/g, " "),
    );
  });

  it("keeps a table that has text around it", () => {
    const text = "Numbers:\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nThat is all";
    const doc = schema.nodeFromJSON(readMarkdown(text, tokens));
    expect(writeMarkdown(doc, schema, tokens)).toBe(text);
  });

  it("ends an address before bold signs", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "https://x.test/a" },
            { type: "text", text: "「重要」", marks: [{ type: "bold" }] },
          ],
        },
      ],
    });
    const { container } = render(
      <MessageText text={writeMarkdown(doc, schema, tokens)} />,
    );
    expect(container.textContent).toBe("https://x.test/a「重要」");
    expect(container.querySelector("a")?.href).toBe("https://x.test/a");
  });

  it("never links a picture inside a link, or to HQ itself", () => {
    const { container } = render(
      <MessageText
        text={
          "[**![build][i]**][u] ![shot](docs/a.png)\n\n[i]: https://a.test/i.png\n[u]: https://a.test/run"
        }
      />,
    );
    const links = [...container.querySelectorAll("a")].map((a) => a.href);
    expect(links).toEqual(["https://a.test/run"]);
    expect(container.textContent).toBe("build shot");
  });

  it("adds no spaces around bold signs", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "今日は" },
            { type: "text", text: "「重要」", marks: [{ type: "bold" }] },
            { type: "text", text: "です" },
          ],
        },
      ],
    });
    const markdown = writeMarkdown(doc, schema, tokens);
    const { container } = render(<MessageText text={markdown} />);
    expect(container.textContent).toBe("今日は「重要」です");
    expect(container.querySelector("strong")?.textContent).toBe("「重要」");
  });

  // Words and signs in any order, the same ones on each run.
  it("shows any typed text as it was typed", () => {
    const parts =
      "a b1 * ** _ __ ~~ ` ``` [ ] ( ) ! < > & | # - + 1. 2) = : \\ / . https://x.test/a_b @coder #general &amp; <b> --- [^1]: [x]: \u00e9 😀".split(
        " ",
      );
    let seed = 11;
    const next = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let run = 0; run < 1000; run++) {
      const typed = Array.from({ length: 1 + next(3) }, () =>
        Array.from({ length: 1 + next(6) }, () => {
          const part = parts[next(parts.length)];
          // "&amp;" inside an address does mean "&".
          return part.startsWith("&a")
            ? ` ${part}`
            : part + (next(2) ? " " : "");
        })
          .join("")
          .trim(),
      );
      const doc = schema.nodeFromJSON({
        type: "doc",
        content: typed.map((text) => ({
          type: "paragraph",
          content: text ? [{ type: "text", text }] : [],
        })),
      });
      const markdown = writeMarkdown(doc, schema, tokens);
      const { container, unmount } = render(<MessageText text={markdown} />);
      if (container.querySelector("table")) {
        unmount();
        continue; // Typing one makes one.
      }
      const words = (t = "") => t.replace(/\s+/g, " ").trim();
      expect(
        words(container.textContent ?? ""),
        JSON.stringify([typed, markdown]),
      ).toBe(words(typed.join(" ")));
      unmount();
    }
  });

  it("makes a table of a typed table", () => {
    const { container } = render(
      <MessageText text={roundTrip("a | b\n--- | ---\n1 | 2")} />,
    );
    expect(container.querySelectorAll("td")).toHaveLength(2);
  });

  it("does not lose what the box cannot edit", () => {
    const table = "| a | b |\n| --- | --- |\n| 1 | 2 |";
    expect(node(table).textContent).toContain("| 1 | 2 |");
    expect(node("- [x] done").textContent).toBe("[x] done");
    expect(node("![pic](https://a.test/b.png)").textContent).toContain("b.png");
  });
});

describe("files on a message", () => {
  const file = {
    id: "blob_1a",
    name: "Plan [v2].pdf",
    type: "application/pdf",
    size: 2048,
  };
  it("go at the end of the text and come back", () => {
    const text = joinFiles("See **this**", [file, { ...file, id: "blob_2b" }]);
    const { body, files } = splitFiles(text);
    expect(body).toBe("See **this**");
    expect(files.map((f) => f.id)).toEqual(["blob_1a", "blob_2b"]);
    expect(files[0].size).toBe(2048);
    expect(splitFiles(joinFiles("", [file])).body).toBe("");
  });
  it("leave ordinary text alone", () => {
    const text = "[a](https://b.test)\n";
    expect(splitFiles(text)).toEqual({ body: text, files: [] });
  });
});

describe("a sent message", () => {
  beforeEach(async () => {
    await useBolsterHqStore.getState().resetWorkspaceData();
  });

  it("shows formatting, and marks only known names", () => {
    const { container } = render(
      <MessageText text="**Done** @coder, mail joe@coder.test or @nobody `@coder`" />,
    );
    expect(container.querySelector("strong")?.textContent).toBe("Done");
    expect(
      [...container.querySelectorAll(".b-mention")].map((e) => e.textContent),
    ).toEqual(["@coder"]);
    expect(container.textContent).toContain("@nobody");
  });

  it("never runs HTML, opens scripts or loads outside pictures", () => {
    const { container } = render(
      <MessageText
        text={
          "<img src=x onerror=alert(1)> [x](javascript:alert(1)) ![p](https://spy.test/a.png)"
        }
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain("javascript:");
    expect(screen.getByText("p")).toHaveAttribute(
      "href",
      "https://spy.test/a.png",
    );
  });

  it("knows a message of only emoji", () => {
    expect(isEmojiOnly("🎉 👍🏽 👨‍👩‍👧 🇨🇦")).toBe(true);
    for (const text of ["12", "#", "ok 👍", " "])
      expect(isEmojiOnly(text)).toBe(false);
  });
});

it("gives the plain words of a message, or its files' names", () => {
  expect(plainText("**Fix** [this](https://a.test)\n\n- one\n- two")).toBe(
    "Fix this\none\ntwo",
  );
  expect(
    plainText('[shot.png](brain-blob://blob_12ab "image/png 20480")'),
  ).toBe("shot.png");
});

it("finds agents only by their whole name, each once", () => {
  const agents = [{ handle: "@coder" }, { handle: "@coo" }];
  const [coder, coo] = agents;
  expect(mentionedAgents("@coo, hi @Coder! And @coo", agents)).toEqual([
    coo,
    coder,
  ]);
  for (const text of ["@coderabbit", "joe@coder.test"])
    expect(mentionedAgents(text, agents)).toEqual([]);
});

describe("suggestions", () => {
  it("put names that start with what was typed first, and hide private ones", async () => {
    await useBolsterHqStore.getState().resetWorkspaceData();
    expect(searchMentions("@", "cod")[0].token).toBe("@coder");
    expect(searchMentions("@", "finance").length).toBeGreaterThan(0);
    useBolsterHqStore.setState({ currentUserId: "elena" });
    expect(searchMentions("@", "finance").map((t) => t.token)).not.toContain(
      "@finance",
    );
    expect(searchMentions("#", "finance-private")).toEqual([]);
  });
});

it("accepts web and email addresses only", () => {
  expect(toWebAddress("example.com/a")).toBe("https://example.com/a");
  expect(toWebAddress("localhost:3000")).toBe("https://localhost:3000");
  expect(toWebAddress("joe@example.com")).toBe("mailto:joe@example.com");
  expect(toWebAddress("javascript:alert(1)")).toBeNull();
  expect(toWebAddress("two words")).toBeNull();
});

describe("delivery", () => {
  const fetchMock = vi.fn();
  const queued = () => useBolsterHqStore.getState().outbox;
  const lastMessage = () =>
    useBolsterHqStore.getState().messages.engineering.at(-1);

  beforeEach(async () => {
    await useBolsterHqStore.getState().resetWorkspaceData();
    fetchMock.mockReset().mockRejectedValue(new Error("unreachable"));
    vi.stubGlobal("fetch", fetchMock);
    useBolsterHqStore.setState({ controlPlaneUrl: "http://hq.test" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    useBolsterHqStore.setState({ controlPlaneUrl: "", outbox: [] });
  });

  it("queues what the server did not take, and keeps it until it does", async () => {
    await useBolsterHqStore.getState().sendText("engineering", "Hello");
    await waitFor(() => expect(queued()).toHaveLength(1));
    expect(lastMessage()?.deliveryStatus).toBe("queued");

    await useBolsterHqStore.getState().flushOutbox();
    expect(queued()).toHaveLength(1);

    // The app opened again and shows the server's copy, without the message.
    useBolsterHqStore.setState((s) => ({
      messages: { ...s.messages, engineering: [] },
    }));
    fetchMock.mockImplementation(async () => Response.json({ ok: true }));
    await useBolsterHqStore.getState().flushOutbox();
    expect(queued()).toHaveLength(0);
    expect(lastMessage()).toMatchObject({
      text: "Hello",
      deliveryStatus: "sent",
    });
    const sent = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/api/v1/messages"))
      .at(-1);
    expect(JSON.parse(sent?.[1].body).message.text).toBe("Hello");
  });

  it("does not send a message deleted while it waited", async () => {
    await useBolsterHqStore.getState().sendText("engineering", "Oops");
    await waitFor(() => expect(queued()).toHaveLength(1));
    useBolsterHqStore
      .getState()
      .deleteMessage("engineering", lastMessage()?.id ?? "");
    expect(queued()).toHaveLength(0);
  });

  const status = (code: number) => async () =>
    Response.json(code === 200 ? { ok: true } : { error: "No" }, {
      status: code,
    });
  const postedTexts = () =>
    fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/api/v1/messages"))
      .map(([, init]) => JSON.parse(init.body).message.text);

  it("sends a waiting message with its latest words", async () => {
    await useBolsterHqStore.getState().sendText("engineering", "Teh plan");
    await waitFor(() => expect(queued()).toHaveLength(1));
    useBolsterHqStore
      .getState()
      .editMessage("engineering", lastMessage()?.id ?? "", "The plan");
    useBolsterHqStore.setState((s) => ({
      messages: { ...s.messages, engineering: [] },
    }));
    fetchMock.mockReset().mockImplementation(status(200));
    await useBolsterHqStore.getState().flushOutbox();
    expect(postedTexts()).toEqual(["The plan"]);
  });

  it("does not send one deleted during the send of another, or its own", async () => {
    const { sendText, deleteMessage } = useBolsterHqStore.getState();
    await sendText("engineering", "First");
    await sendText("engineering", "Second");
    await waitFor(() => expect(queued()).toHaveLength(2));
    const second = lastMessage()?.id ?? "";
    fetchMock.mockReset().mockImplementation(async (_url, init) => {
      if (init?.method === "POST") deleteMessage("engineering", second);
      return Response.json({ ok: true });
    });
    await useBolsterHqStore.getState().flushOutbox();
    expect(postedTexts()).toEqual(["First"]);
    expect(lastMessage()?.text).toBe("First");

    let fail = (_: Error) => {};
    fetchMock
      .mockReset()
      .mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    await sendText("engineering", "Third");
    const failSend = fail;
    deleteMessage("engineering", lastMessage()?.id ?? "");
    failSend(new Error("unreachable"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(queued()).toHaveLength(0);
  });

  it("gives back the words of a message the server refuses", async () => {
    fetchMock.mockImplementation(status(403));
    const before = lastMessage()?.id;
    await useBolsterHqStore.getState().sendText("engineering", "Not allowed");
    await waitFor(() => expect(readDraft("engineering")).toBe("Not allowed"));
    expect(queued()).toHaveLength(0);
    expect(lastMessage()?.id).toBe(before);
  });

  it("attaches a finished upload to its own draft only", async () => {
    let finish = (_: Response) => {};
    fetchMock.mockImplementation(
      () => new Promise((resolve) => (finish = resolve)),
    );
    addFiles("edit:a", "engineering", [new File(["x"], "a.txt")]);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    discardEdit("edit:a", "");
    writeDraft("edit:b", "B");
    finish(Response.json({ blob: { id: "blob_1" } }));
    // The abandoned file is deleted, and no draft gets it.
    await waitFor(() =>
      expect(fetchMock.mock.lastCall?.[1].method).toBe("DELETE"),
    );
    expect(readDraft("edit:a")).toBe("");
    expect(readDraft("edit:b")).toBe("B");
  });
});
