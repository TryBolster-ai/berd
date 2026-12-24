import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnswerRows } from "../agents/AnswerRows";
import { useAnswers } from "../agents/answers";
import { whoAnswers } from "../agents/whoAnswers";
import { setConnected } from "../apps/__tests__/connected";
import { createSeedWorkspace } from "../seedData";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
}));

describe("which agent answers", () => {
  const agents = [
    { id: "coo", handle: "@coo" },
    { id: "coder", handle: "@coder" },
  ];
  const mine = { author: "Mike", isAgent: false };
  const bens = { author: "Ben", isAgent: false };
  const coos = { author: "@coo", isAgent: true };
  const who = (text: string, more: object = {}) =>
    whoAnswers({
      text,
      threadKey: "general",
      agents,
      before: [],
      me: "Mike",
      ...more,
    }).map((a) => (a.addressed ? a.agentId : `${a.agentId}?`));

  it("is every one that is mentioned", () => {
    expect(who("@coo and @coder, what day is it?")).toEqual(["coo", "coder"]);
    expect(who("what day is it?")).toEqual([]);
    expect(who("@finance, how much is left?")).toEqual([]);
  });

  it("is the agent of a chat with one, whoever is mentioned", () => {
    const chat = { threadKey: "dm:to-agent:coo:mike" };
    expect(who("hello", chat)).toEqual(["coo"]);
    expect(who("what does @coder do?", chat)).toEqual(["coo"]);
    expect(who("@mike is cool", chat)).toEqual(["coo"]);
  });

  it("is perhaps the one they were just talking with", () => {
    expect(who("and tomorrow?", { before: [mine, coos] })).toEqual(["coo?"]);
    expect(who("and?", { before: [mine, coos, mine] })).toEqual(["coo?"]);
    // Somebody else joined, or it talked with somebody else.
    expect(who("sure", { before: [mine, coos, bens] })).toEqual([]);
    expect(who("sure", { before: [bens, coos] })).toEqual([]);
    expect(who("@ben look", { before: [mine, coos] })).toEqual([]);
    // What HQ itself posts is no agent.
    const hq = { author: "HQ", isAgent: true };
    expect(who("ok", { before: [mine, hq] })).toEqual([]);
  });

  it("is perhaps the one that spoke last in a thread, whoever asked it", () => {
    const thread = { inThread: true };
    expect(who("why?", { ...thread, before: [coos] })).toEqual(["coo?"]);
    expect(who("why?", { ...thread, before: [bens, coos] })).toEqual(["coo?"]);
    expect(who("why?", { ...thread, before: [coos, bens] })).toEqual([]);
  });
});

describe("an answer in the chat", () => {
  const hq = () => useBolsterHqStore.getState();
  const KEY = "general-test";
  /** How each request is answered, in turn. */
  let answers: ((send: (line: object) => void, end: () => void) => void)[];
  let asked: { path: string; body: Record<string, unknown> }[];

  beforeEach(async () => {
    window.localStorage.clear();
    useAnswers.setState({ answers: [] });
    await hq().resetWorkspaceData();
    const seed = createSeedWorkspace();
    const [channel] = seed.channels;
    answers = [];
    asked = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url).pathname;
        if (!path.endsWith("/answer"))
          return Response.json({ ok: true, status: "applied" });
        asked.push({ path, body: JSON.parse(String(init?.body)) });
        const answer = answers.shift();
        return new Response(
          new ReadableStream({
            start(to) {
              const encoder = new TextEncoder();
              answer?.(
                (line) =>
                  to.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)),
                () => to.close(),
              );
            },
          }),
        );
      }),
    );
    useBolsterHqStore.setState({
      controlPlaneUrl: "http://hq.test",
      hydrated: true,
      channels: [{ ...channel, id: KEY, private: false }],
      messages: { [KEY]: [] },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    useBolsterHqStore.setState({ controlPlaneUrl: "" });
  });

  const posted = (id: string, text: string) => ({
    done: true,
    answered: true,
    message: {
      ...{ id, author: "@coder", badge: "Coder", isAgent: true, text },
      ...{ time: "10:00 AM", reactions: [], replies: [] },
    },
  });
  const texts = () => hq().messages[KEY].map((m) => m.text);

  it("shows while it is written, and is then a message", async () => {
    let send: (line: object) => void = () => {};
    let end = () => {};
    answers = [
      (s, e) => {
        send = s;
        end = e;
      },
    ];
    render(<AnswerRows threadKey={KEY} />);
    await act(() => hq().sendText(KEY, "@coder what day is it?"));
    expect(await screen.findByText("Thinking…")).toBeInTheDocument();
    expect(asked[0].path).toBe("/api/v1/agents/coder/answer");
    expect(asked[0].body).toMatchObject({
      threadKey: KEY,
      messageId: hq().messages[KEY][0].id,
      inThread: false,
      addressed: true,
      timeZone: expect.any(String),
    });

    await act(async () => send({ text: "Let me look" }));
    expect(await screen.findByText("Let me look")).toBeInTheDocument();
    await act(async () => {
      send({ again: true });
      send({ text: "It is " });
      send({ text: "Thursday" });
    });
    expect(await screen.findByText("It is Thursday")).toBeInTheDocument();
    await act(async () => {
      send(posted("a1", "It is Thursday"));
      end();
    });
    await vi.waitFor(() => expect(useAnswers.getState().answers).toEqual([]));
    expect(texts()).toEqual(["@coder what day is it?", "It is Thursday"]);
  });

  it("says why there is none, and never makes one up", async () => {
    const user = userEvent.setup();
    answers = [
      (send, end) => {
        send({ error: "No AI account is connected.", needsAi: true });
        end();
      },
      (send, end) => {
        send(posted("a2", "Hi!"));
        end();
      },
    ];
    setConnected({});
    render(<AnswerRows threadKey={KEY} />);
    await act(() => hq().sendText(KEY, "@coder hello"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No answer. No AI account is connected.",
    );
    expect(texts()).toEqual(["@coder hello"]);
    expect(
      screen.getByRole("button", { name: "Connect an AI account" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(texts()).toEqual(["@coder hello", "Hi!"]));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(asked[1].body).toEqual(asked[0].body);
  });

  it("tells when the connection broke, until the answer comes after all", async () => {
    answers = [(_, end) => end()];
    render(<AnswerRows threadKey={KEY} />);
    await act(() => hq().sendText(KEY, "@coder hello"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /The answer may still come/,
    );
  });

  it("asks several agents in turn", async () => {
    const ends: (() => void)[] = [];
    const answer = (id: string) => (send: (l: object) => void, e: () => void) =>
      ends.push(() => {
        send(posted(id, id));
        e();
      });
    answers = [answer("one"), answer("two")];
    render(<AnswerRows threadKey={KEY} />);
    await act(() => hq().sendText(KEY, "@coder and @designer, hello"));
    expect(await screen.findByText("Thinking…")).toBeInTheDocument();
    expect(screen.getByText("Answers next")).toBeInTheDocument();
    expect(asked).toHaveLength(1);
    await act(async () => ends[0]());
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    await act(async () => ends[1]());
    await vi.waitFor(() =>
      expect(texts()).toEqual(["@coder and @designer, hello", "one", "two"]),
    );
  });

  it("says nothing about an agent that was perhaps meant", async () => {
    const me = hq().people.find((p) => p.id === hq().currentUserId)?.name ?? "";
    const base = { badge: "", time: "", reactions: [], replies: [] };
    useBolsterHqStore.setState({
      messages: {
        [KEY]: [
          { ...base, id: "q", author: me, isAgent: false, text: "@coder hi" },
          { ...base, id: "a", author: "@coder", isAgent: true, text: "Hi" },
        ],
      },
    });
    let fail = () => {};
    answers = [
      (send, end) => {
        fail = () => {
          send({ error: "It is busy", needsAi: false });
          end();
        };
      },
    ];
    render(<AnswerRows threadKey={KEY} />);
    await act(() => hq().sendText(KEY, "ok thanks"));
    await vi.waitFor(() =>
      expect(asked[0]?.body).toMatchObject({ addressed: false }),
    );
    expect(screen.queryByText("Thinking…")).toBeNull();
    await act(async () => fail());
    await vi.waitFor(() => expect(useAnswers.getState().answers).toEqual([]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("answers in a thread when asked about a message", async () => {
    await act(() => hq().sendText(KEY, "The export is empty"));
    const [{ id }] = hq().messages[KEY];
    answers = [
      (send, end) => {
        const reply = {
          ...{ id: "r1", author: "@coder", isAgent: true },
          ...{ time: "10:00 AM", text: "Look at the filter" },
        };
        send({ done: true, answered: true, msgId: id, reply });
        end();
      },
    ];
    await act(() => hq().runAgentOnMessage(KEY, id, "@coder"));
    expect(hq().activeThread).toEqual({ key: KEY, msgId: id });
    expect(asked[0].body).toMatchObject({ messageId: id, inThread: true });
    expect(hq().messages[KEY][0].replies.map((r) => r.text)).toEqual([
      "Look at the filter",
    ]);
  });
});
