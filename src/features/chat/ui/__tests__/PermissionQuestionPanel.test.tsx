import type {
  PermissionOption,
  RequestPermissionRequest,
} from "@agentclientprotocol/sdk";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatSession,
  useChatSessionStore,
} from "@/features/chat/stores/chatSessionStore";
import {
  PERMISSION_CANCELLED,
  usePermissionQuestionStore,
} from "@/features/chat/stores/permissionQuestionStore";
import { renderWithProviders } from "@/test/render";
import { PermissionQuestionPanel } from "../PermissionQuestionPanel";

/** What goose offers with every question, in this order. */
const OPTIONS: PermissionOption[] = [
  { optionId: "allow_always", name: "Always", kind: "allow_always" },
  { optionId: "allow_once", name: "Once", kind: "allow_once" },
  { optionId: "reject_once", name: "No", kind: "reject_once" },
  { optionId: "reject_always", name: "Never", kind: "reject_always" },
];

function ask(
  toolCall: Partial<RequestPermissionRequest["toolCall"]>,
  options = OPTIONS,
) {
  const respond = vi.fn();
  act(() =>
    usePermissionQuestionStore.getState().add({
      id: crypto.randomUUID(),
      request: {
        sessionId: "chat",
        toolCall: { toolCallId: "a", ...toolCall },
        options,
      },
      respond,
    }),
  );
  return respond;
}

const command = (text: string, cwd?: string) => ({
  title: `Run command · ${text}`,
  rawInput: { command: text, cwd },
});

const chose = (optionId: string) => ({
  outcome: { outcome: "selected", optionId },
});

const button = (name: string) => screen.getByRole("button", { name });
const panel = () => screen.queryByTestId("permission-question");

/** jsdom has no layout, so every box is said to hold this much and show 100. */
function contentIsHigh(height: number) {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(height);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(100);
}

/** A person has had the time to read it. */
const read = () => act(() => vi.advanceTimersByTime(600));

function renderChat(harnessId = "codex-acp") {
  useChatSessionStore.setState({
    sessions: [
      {
        id: "chat",
        title: "Chat",
        workingDir: "/work/folder-of-chat",
        executionTarget: { harnessId },
      },
    ] as ChatSession[],
  });
  const send = vi.fn();
  renderWithProviders(
    <>
      <PermissionQuestionPanel sessionId="chat" />
      <textarea
        aria-label="Message"
        onKeyDown={({ key }) => key === "Enter" && send()}
      />
    </>,
  );
  return { composer: screen.getByLabelText("Message"), send };
}

describe("PermissionQuestionPanel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    usePermissionQuestionStore.setState({ questionsBySessionId: {} });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is not there as long as nobody asks", () => {
    renderChat();
    expect(panel()).not.toBeInTheDocument();
  });

  describe("what it says", () => {
    it("shows the whole command and the folder it runs in", () => {
      contentIsHigh(400);
      renderChat();
      const long = `echo ${"x".repeat(3_000)} && rm -rf build`;
      ask(command(long, "/work/elsewhere"));
      expect(
        screen.getByRole("heading", { name: "Codex wants to run a command" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Command" })).toHaveTextContent(
        long,
      );
      expect(screen.getByText("Runs in")).toBeInTheDocument();
      expect(screen.getByText("/work/elsewhere")).toBeInTheDocument();
      expect(
        screen.getByText("1 long line, scroll to read all of it"),
      ).toBeInTheDocument();
    });

    it("says so when something does not fit, and how long the command is", () => {
      contentIsHigh(400);
      renderChat();
      ask(
        command(Array.from({ length: 30 }, (_, n) => `step ${n}`).join("\n")),
      );
      expect(
        screen.getByText("30 lines, scroll to read all of them"),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/There is more here than fits/),
      ).toBeInTheDocument();
    });

    it("does not say so when all of it is in sight", () => {
      contentIsHigh(100);
      renderChat();
      ask(command("ls"));
      expect(screen.queryByText(/scroll/i)).not.toBeInTheDocument();
    });

    it("writes out characters that would hide what a command does", () => {
      renderChat();
      ask(command("ls\u202e"));
      expect(screen.getByRole("region", { name: "Command" })).toHaveTextContent(
        "ls\\u{202e}",
      );
    });

    it("shows a change of a file line by line", () => {
      renderChat("claude-acp");
      ask({
        title: "Edit",
        rawInput: {
          file_path: "/work/a.ts",
          old_string: "one",
          new_string: "two",
        },
      });
      expect(
        screen.getByRole("heading", {
          name: "Claude Code wants to change a file",
        }),
      ).toBeInTheDocument();
      const changes = screen.getByRole("region", {
        name: "Changes in /work/a.ts",
      });
      expect(changes).toHaveTextContent("-one");
      expect(changes).toHaveTextContent("+two");
      expect(screen.queryByText(/is replaced/)).not.toBeInTheDocument();
    });

    it("does not claim to know whether a written file is new", () => {
      renderChat("claude-acp");
      ask({ rawInput: { file_path: "/work/a.ts", content: "all" } });
      expect(
        screen.getByText("If the file exists already, all of it is replaced."),
      ).toBeInTheDocument();
    });

    it("counts files and not changes", () => {
      renderChat();
      const diff = (path: string) =>
        ({ type: "diff", path, oldText: "a", newText: "b" }) as const;
      ask({ content: [diff("/a"), diff("/a"), diff("/b")] });
      expect(
        screen.getByRole("heading", { name: "Codex wants to change 2 files" }),
      ).toBeInTheDocument();
    });

    it("admits it when the agent does not say what it wants to change", () => {
      renderChat();
      ask({ title: "Edit files", rawInput: {} });
      expect(
        screen.getByRole("heading", { name: "Codex asks if it may do this" }),
      ).toBeInTheDocument();
      expect(screen.getByText("Edit files")).toBeInTheDocument();
      expect(
        screen.getByText(/It doesn't say which files or what exactly/),
      ).toBeInTheDocument();
      // The folder of the chat, and not as if the step stayed inside it.
      expect(screen.getByText("This chat works in")).toBeInTheDocument();
      expect(screen.getByText("/work/folder-of-chat")).toBeInTheDocument();
      expect(screen.queryByText("Runs in")).not.toBeInTheDocument();
    });
  });

  describe("the answers", () => {
    it.each([
      ["Always allow", "allow_always"],
      ["Allow once", "allow_once"],
      ["Deny", "reject_once"],
    ])("sends what %s stands for", (name, optionId) => {
      renderChat();
      const respond = ask(command("ls"));
      read();
      fireEvent.click(button(name));
      expect(respond).toHaveBeenCalledExactlyOnceWith(chose(optionId));
      expect(panel()).not.toBeInTheDocument();
    });

    it("has only these three, with deny next to the text field", () => {
      renderChat();
      ask(command("ls"));
      expect(
        screen.getAllByRole("button").map(({ textContent }) => textContent),
      ).toEqual(["Always allow", "Allow once", "Deny"]);
    });

    it("offers to always allow only when the agent does", () => {
      renderChat();
      ask(
        command("ls"),
        OPTIONS.filter(({ kind }) => kind !== "allow_always"),
      );
      expect(
        screen.queryByRole("button", { name: "Always allow" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/"Always allow"/)).not.toBeInTheDocument();
    });

    it("can always be denied, also when the agent offers no way to", () => {
      renderChat();
      const respond = ask(command("ls"), OPTIONS.slice(0, 2));
      fireEvent.click(button("Deny"));
      expect(respond).toHaveBeenCalledWith(PERMISSION_CANCELLED);
    });

    it.each([
      ["codex-acp", command("ls"), /begin the same way, in every folder/],
      ["codex-acp", { title: "Edit files" }, /doesn't say how long/],
      ["claude-acp", command("ls"), /Claude Code decides how far/],
      ["goose", command("ls"), /in every chat with Goose/],
      ["amp-acp", command("ls"), /doesn't say how long/],
    ])("says how long always is with %s", (harnessId, toolCall, words) => {
      renderChat(harnessId);
      ask(toolCall);
      expect(screen.getByText(words)).toBeInTheDocument();
    });

    it("says that Codex stops when it is denied, and only Codex", () => {
      renderChat("codex-acp");
      ask(command("ls"));
      expect(screen.getByText(/Codex stops/)).toBeInTheDocument();
      act(() => usePermissionQuestionStore.getState().withdrawAll("chat"));
      act(() =>
        useChatSessionStore.setState({
          sessions: [
            { id: "chat", executionTarget: { harnessId: "claude-acp" } },
          ] as ChatSession[],
        }),
      );
      ask(command("ls"));
      expect(screen.queryByText(/stops/)).not.toBeInTheDocument();
    });
  });

  describe("several questions", () => {
    it("come one after the other, and it says how many are left", () => {
      renderChat();
      const first = ask(command("one"));
      const second = ask(command("two"));
      const region = () => screen.getByRole("region", { name: "Command" });
      expect(region()).toHaveTextContent("one");
      expect(
        screen.getByText("1 more question after this"),
      ).toBeInTheDocument();
      read();
      fireEvent.click(button("Allow once"));
      expect(first).toHaveBeenCalledOnce();
      expect(region()).toHaveTextContent("two");
      expect(second).not.toHaveBeenCalled();
      expect(screen.queryByText(/after this/)).not.toBeInTheDocument();
    });

    it("does not let the second half of a double click allow the next one", () => {
      renderChat();
      ask(command("one"));
      const second = ask(command("two"));
      read();
      fireEvent.click(button("Allow once"));
      // Prevented, so that the focus does not stay on the button either.
      expect(fireEvent.mouseDown(button("Allow once"))).toBe(false);
      fireEvent.click(button("Allow once"));
      fireEvent.click(button("Always allow"));
      expect(second).not.toHaveBeenCalled();
      read();
      expect(fireEvent.mouseDown(button("Allow once"))).toBe(true);
      fireEvent.click(button("Allow once"));
      expect(second).toHaveBeenCalledWith(chose("allow_once"));
    });

    it("lets a person deny at once", () => {
      renderChat();
      const respond = ask(command("one"));
      fireEvent.click(button("Deny"));
      expect(respond).toHaveBeenCalledWith(chose("reject_once"));
    });
  });

  describe("the keyboard", () => {
    it("leaves a person who is writing where they are", () => {
      const { composer, send } = renderChat();
      composer.focus();
      const respond = ask(command("ls"));
      read();
      expect(composer).toHaveFocus();
      fireEvent.keyDown(composer, { key: "Enter" });
      expect(send).toHaveBeenCalledOnce();
      expect(respond).not.toHaveBeenCalled();
      expect(panel()).toBeInTheDocument();
    });

    it("goes to the question, but to none of its buttons, when it is nowhere", () => {
      renderChat();
      const respond = ask(command("ls"));
      read();
      expect(panel()).toHaveFocus();
      fireEvent.keyDown(panel() as HTMLElement, { key: "Enter" });
      expect(respond).not.toHaveBeenCalled();
    });

    it("goes to the next question, and back to the text after the last", () => {
      const { composer } = renderChat();
      composer.focus();
      ask(command("one"));
      ask(command("two"));
      read();
      act(() => button("Allow once").focus());
      fireEvent.click(button("Allow once"));
      expect(panel()).toHaveFocus();
      act(() => button("Deny").focus());
      fireEvent.click(button("Deny"));
      expect(panel()).not.toBeInTheDocument();
      expect(composer).toHaveFocus();
    });
  });

  it("is said aloud when it comes", () => {
    renderChat();
    ask(command("ls"));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Codex wants to run a command",
    );
  });

  it("goes away when the question is taken back", () => {
    renderChat();
    ask(command("ls"));
    act(() => usePermissionQuestionStore.getState().withdrawAll("chat"));
    expect(panel()).not.toBeInTheDocument();
  });
});
