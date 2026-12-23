import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { useModes } from "../editors/page/features/together/suggesting/mode";
import { AgentPanel } from "../panels/AgentPanel";
import { lastRequest, loadChat, useChats } from "../panels/agent/agentChat";
import { rememberAsked, wasAskedHere } from "../panels/agent/askedHere";
import { ownKey } from "../panels/agent/whose";
import { useDrafts } from "../panels/agent/drafts";
import { ideasFor } from "../panels/agent/ideaList";
import { filesNamed, namingAt } from "../panels/agent/namingFiles";
import { runSteps } from "../panels/agent/steps";
import { openFileActions, useOpenFile } from "../screen/useOpenFile";
import type { FileChatMessage, FileKind, HqFile } from "../types";
import { useFiles } from "../useFiles";

const api = vi.hoisted(() => ({
  chat: vi.fn(),
  ask: vi.fn(),
  stopAgent: vi.fn(),
  undoAgent: vi.fn(),
  clearChat: vi.fn(),
  carriedOut: vi.fn(),
}));
vi.mock("../api", () => ({ fileApi: api }));

const fileOf = (more: Partial<HqFile> = {}) =>
  ({
    id: "f1",
    kind: "page",
    title: "Plan",
    role: "editor",
    trashed: false,
    ...more,
  }) as HqFile;
const says = (
  id: string,
  more: Partial<FileChatMessage> = {},
): FileChatMessage => ({
  id,
  role: "agent",
  text: `Answer ${id}`,
  at: "2026-01-01T00:00:00.000Z",
  canUndo: false,
  ...more,
});
const asks = (text: string, more: Partial<FileChatMessage> = {}) =>
  says(`q-${text}`, { role: "user", text, ...more });

/** What the server has for this person. */
const has = (messages: FileChatMessage[], working = false) =>
  api.chat.mockResolvedValue({ messages, working });

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({});
  has([]);
  useChats.setState({}, true);
  useDrafts.setState({ written: {}, agentId: null, suggest: false });
  openFileActions.reset("f1");
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const box = () => screen.getByLabelText<HTMLTextAreaElement>(/Message to/);
const write = (text: string) =>
  fireEvent.change(box(), { target: { value: text } });
const press = (key: string, more = {}) =>
  fireEvent.keyDown(box(), { key, ...more });

describe("asking in the panel", () => {
  it("sends with Enter, after the page was saved, and keeps Shift and Enter for a new line", async () => {
    const flush = vi.fn().mockResolvedValue(undefined);
    openFileActions.register({ flush });
    render(<AgentPanel file={fileOf()} />);
    await screen.findByText("Summarise it");
    write("What is this?");
    press("Enter", { shiftKey: true });
    expect(api.ask).not.toHaveBeenCalled();
    has([asks("What is this?")], true);
    press("Enter");
    await vi.waitFor(() =>
      expect(api.ask).toHaveBeenCalledWith("f1", { message: "What is this?" }),
    );
    expect(flush).toHaveBeenCalled();
    expect(box().value).toBe("");
    expect(screen.getByText("What is this?")).toBeTruthy();
    expect(screen.getByLabelText("Stop")).toBeTruthy();
  });

  it("says what is on the screen for files the server cannot read itself", async () => {
    openFileActions.register({ read: async () => "a1 = 3" });
    render(<AgentPanel file={fileOf({ kind: "sheet" })} />);
    await screen.findByText("Explain it");
    write("Add it up");
    press("Enter");
    await vi.waitFor(() =>
      expect(api.ask).toHaveBeenCalledWith("f1", {
        message: "Add it up",
        content: "a1 = 3",
      }),
    );
  });

  it("gives the words back when they did not arrive", async () => {
    api.ask.mockRejectedValue(new Error("HQ could not be reached"));
    render(<AgentPanel file={fileOf()} />);
    await screen.findByText("Summarise it");
    write("Hello");
    press("Enter");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "HQ could not be reached",
    );
    expect(box().value).toBe("Hello");
    expect(screen.queryByLabelText("Stop")).toBeNull();
  });

  it("keeps what was typed while the question was on its way", async () => {
    let refuse = (_err: Error) => {};
    api.ask.mockReturnValue(
      new Promise((_resolve, reject) => {
        refuse = reject;
      }),
    );
    render(<AgentPanel file={fileOf()} />);
    await screen.findByText("Summarise it");
    write("First");
    press("Enter");
    await vi.waitFor(() => expect(api.ask).toHaveBeenCalled());
    write("And another");
    // Another window of the same person was faster.
    has([asks("From there")], true);
    refuse(new Error("The agent is still working on the last request"));
    expect(await screen.findByText("From there")).toBeTruthy();
    expect(box().value).toBe("First\nAnd another");
    expect(screen.getByLabelText("Stop")).toBeTruthy();
  });

  it("shows nothing of it to someone else who signs in here", async () => {
    has([asks("My salary")]);
    const { currentUserId } = useBolsterHqStore.getState();
    render(<AgentPanel file={fileOf()} />);
    await screen.findByText("My salary");
    write("And yours");
    has([]);
    act(() => useBolsterHqStore.setState({ currentUserId: "someone-else" }));
    expect(screen.queryByText("My salary")).toBeNull();
    expect(box().value).toBe("");
    act(() => useBolsterHqStore.setState({ currentUserId }));
    expect(box().value).toBe("And yours");
  });

  it("keeps what one was typing for each file", async () => {
    const first = render(<AgentPanel file={fileOf()} />);
    write("About the plan");
    first.unmount();
    const other = render(<AgentPanel file={fileOf({ id: "f2" })} />);
    expect(box().value).toBe("");
    other.unmount();
    render(<AgentPanel file={fileOf()} />);
    expect(box().value).toBe("About the plan");
  });

  it("lets the agent suggest while one is suggesting in the page", async () => {
    render(<AgentPanel file={fileOf()} />);
    await screen.findByText("Summarise it");
    act(() => useModes.setState({ f1: "suggesting" }));
    const toggle = screen.getByRole("button", { name: "Suggest" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    write("Shorter");
    press("Enter");
    await vi.waitFor(() =>
      expect(api.ask.mock.lastCall?.[1].suggest).toBe(true),
    );
    act(() => useModes.setState({}, true));
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  it("asks about the selected text until it is taken off", async () => {
    openFileActions.register({
      selection: () => ({ text: "two words", anchor: null }),
    });
    render(<AgentPanel file={fileOf()} />);
    await screen.findByText("Explain this");
    write("Why?");
    press("Enter");
    await vi.waitFor(() =>
      expect(api.ask.mock.lastCall?.[1].selection).toBe("two words"),
    );
    fireEvent.click(screen.getByLabelText("Leave the selected text out"));
    expect(screen.queryByText("two words", { selector: "button" })).toBeNull();
  });

  it.each([
    "page",
    "document",
  ] as const)("offers to suggest in a %s, to someone who may change it", async (kind) => {
    const page = render(<AgentPanel file={fileOf({ kind })} />);
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
    write("Shorter");
    press("Enter");
    await vi.waitFor(() =>
      expect(api.ask.mock.lastCall?.[1].suggest).toBe(true),
    );
    page.unmount();
    const reader = render(
      <AgentPanel file={fileOf({ kind, role: "viewer" })} />,
    );
    expect(screen.queryByRole("button", { name: "Suggest" })).toBeNull();
    reader.unmount();
    render(<AgentPanel file={fileOf({ kind: "pdf" })} />);
    expect(screen.queryByRole("button", { name: "Suggest" })).toBeNull();
  });
});

describe("an answer in the panel", () => {
  it("can be undone when it changed the file", async () => {
    has([asks("Shorter"), says("a", { canUndo: true })]);
    render(<AgentPanel file={fileOf()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await vi.waitFor(() =>
      expect(api.undoAgent).toHaveBeenCalledWith("f1", "a"),
    );
  });

  it("asks the same again when it failed, with what was selected then", async () => {
    has([
      asks("Why?", { selection: "two words", files: ["f9"] }),
      says("a", { failed: true, text: "The model could not be reached" }),
    ]);
    render(<AgentPanel file={fileOf()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await vi.waitFor(() =>
      expect(api.ask).toHaveBeenCalledWith("f1", {
        message: "Why?",
        selection: "two words",
        files: ["f9"],
        agentId: undefined,
        again: true,
      }),
    );
  });

  it("offers to try again only for the last one", async () => {
    has([
      asks("One"),
      says("a", { failed: true }),
      asks("Two"),
      says("b", { text: "Fine" }),
    ]);
    render(<AgentPanel file={fileOf()} />);
    await screen.findByText("Fine");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(lastRequest("other", [])).toBeNull();
  });
});

describe("steps that only the open editor can carry out", () => {
  const steps = says("m1", { operations: [{ do: "rotate" }] });

  it("does them once, in the window that asked", async () => {
    const apply = vi.fn().mockResolvedValue("Turned page 1");
    openFileActions.register({ apply });
    has([asks("Turn it"), steps]);
    render(<AgentPanel file={fileOf({ kind: "pdf" })} />);
    // Asked in another window: this one only offers it.
    await screen.findByRole("button", { name: "Do it now" });
    expect(apply).not.toHaveBeenCalled();
    cleanup();

    rememberAsked("f1");
    render(<AgentPanel file={fileOf({ kind: "pdf" })} />);
    await vi.waitFor(() =>
      expect(api.carriedOut).toHaveBeenCalledWith("f1", "m1", {
        result: "Turned page 1",
      }),
    );
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith([{ do: "rotate" }]);
  });

  it("does not do them twice at the same time, or after HQ was closed halfway", async () => {
    let finish = (_: string) => {};
    const apply = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const read = async () => "A page";
    void runSteps("f1", steps, { apply, read });
    void runSteps("f1", steps, { apply, read });
    await vi.waitFor(() => expect(apply).toHaveBeenCalled());
    finish("Done");
    await vi.waitFor(() => expect(api.carriedOut).toHaveBeenCalledTimes(1));
    expect(apply).toHaveBeenCalledTimes(1);

    localStorage.setItem("hq-agent-begun:m1", "earlier");
    await runSteps("f1", steps, { apply, read });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(api.carriedOut).toHaveBeenLastCalledWith("f1", "m1", {
      result: expect.stringMatching(/closed before/),
      failed: true,
    });
  });

  it("tells the agent why when it did not work, with the file as it is now", async () => {
    const apply = () => Promise.reject(new Error("No page 9"));
    await runSteps("f1", steps, { apply, read: async () => "8 pages" });
    expect(api.carriedOut).toHaveBeenLastCalledWith("f1", "m1", {
      result: "No page 9",
      failed: true,
      content: "8 pages",
    });
    // The new steps are for this window, whoever asked.
    expect(wasAskedHere("f1")).toBe(true);
    // It was closed in between. Then only the reason is known.
    const read = () => Promise.reject(new Error("Closed"));
    await runSteps("f1", says("m2", steps), { apply, read });
    expect(api.carriedOut.mock.lastCall?.[2]).toEqual({
      result: "No page 9",
      failed: true,
    });
  });

  it("sends the file along for a formula with a mistake, and not when all is well", async () => {
    const read = vi.fn(async () => "B1 = #REF!");
    const outcomeOf = async (id: string, result: string) => {
      const apply = async () => result;
      await runSteps("f1", says(id, { operations: [{}] }), { apply, read });
      return api.carriedOut.mock.lastCall?.[2];
    };
    const wrong = "Costs!B1 shows #REF!, with =A1";
    expect(await outcomeOf("m3", wrong)).toEqual({
      result: wrong,
      content: "B1 = #REF!",
    });
    const fine = "Filled in B1 to show item #4";
    expect(await outcomeOf("m4", fine)).toEqual({ result: fine });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("says that it is putting something right, and who is", async () => {
    has(
      [
        asks("Add it", { agentId: "a7" }),
        says("m1", {
          operations: [{}],
          applied: false,
          result: "No sheet Cost",
          corrected: true,
        }),
      ],
      true,
    );
    render(<AgentPanel file={fileOf({ kind: "sheet" })} />);
    expect(await screen.findByText("Putting it right")).toBeTruthy();
    expect(screen.getByText("This did not work at first")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("No sheet Cost");
  });

  it("opens the rest of a long list of what it did", async () => {
    const lines = [1, 2, 3, 4, 5, 6].map((n) => `Did step ${n}`);
    has([
      asks("Do it"),
      says("m1", { ...steps, applied: true, result: lines.join("\n") }),
    ]);
    render(<AgentPanel file={fileOf({ kind: "sheet" })} />);
    const more = await screen.findByRole("button", { name: "and 2 more" });
    expect(screen.queryByText(/Did step 5/)).toBeNull();
    fireEvent.click(more);
    expect(screen.getByText(/Did step 6/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.queryByText(/Did step 5/)).toBeNull();
  });
});

describe("files to read along", () => {
  it("knows a name with spaces while it is typed, and leaves addresses alone", () => {
    expect(namingAt("Compare with @holiday pol", 25)).toEqual({
      from: 13,
      query: "holiday pol",
    });
    expect(namingAt("ana@bolster.com", 15)).toBeNull();
    expect(namingAt("@a\nnext", 7)).toBeNull();
  });

  it("finds files by the beginning of each word, the last opened first", () => {
    const list = [
      fileOf({ id: "a", title: "Holiday policy" }),
      fileOf({ id: "b", title: "Holidays", openedAt: "2026-02-01" }),
      fileOf({ id: "d", title: "Holiday", kind: "folder" }),
    ];
    const ids = (query: string, without: string[] = []) =>
      filesNamed(list, query, without).map((f) => f.id);
    expect(ids("holi")).toEqual(["b", "a"]);
    expect(ids("pol hol")).toEqual(["a"]);
    expect(ids("oliday")).toEqual([]);
    expect(ids("", ["b"])).toEqual(["a"]);
  });

  it("puts the name in the sentence and sends the file along", async () => {
    useFiles.setState({
      files: { f9: fileOf({ id: "f9", title: "Holiday policy" }) },
    });
    render(<AgentPanel file={fileOf()} />);
    await screen.findByText("Summarise it");
    write("Compare with @holi");
    press("Enter");
    expect(box().value).toBe("Compare with Holiday policy");
    press("Enter");
    await vi.waitFor(() =>
      expect(api.ask.mock.lastCall?.[1]).toEqual({
        message: "Compare with Holiday policy",
        files: ["f9"],
      }),
    );
  });
});

describe("ideas to start from", () => {
  const all: FileKind[] = [
    "page",
    "document",
    "sheet",
    "slides",
    "database",
    "pdf",
    "text",
    "image",
    "other",
  ];
  const labels = (kind: FileKind, mayChange: boolean, more = {}) =>
    ideasFor(kind, { mayChange, empty: false, selected: false, ...more }).map(
      (i) => i.label,
    );

  it("never offers a change to someone who may only read", () => {
    for (const kind of all)
      expect(labels(kind, false).join()).not.toMatch(/shorter|Fix|Write|Add/);
  });

  it("fits what is there", () => {
    expect(labels("sheet", true).join()).toMatch(/formula/);
    expect(labels("document", true).join()).toMatch(/shorter.*table.*looks/);
    expect(labels("page", true, { empty: true }).join()).toMatch(/draft/);
    expect(labels("page", true, { selected: true })).toContain("Explain this");
  });
});

it("goes on showing an answer that was written while the panel was closed", async () => {
  has([asks("Hi")], true);
  await loadChat("f1");
  has([asks("Hi"), says("a", { text: "Hello" })]);
  await loadChat("f1");
  expect(useChats.getState()[ownKey("f1")]).toMatchObject({
    working: false,
    writing: "",
  });
  render(<AgentPanel file={fileOf()} />);
  expect(screen.getByText("Hello")).toBeTruthy();
  expect(useOpenFile.getState().fileId).toBe("f1");
});
