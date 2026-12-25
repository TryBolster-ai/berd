import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";
import { getPermissionQuestionDetails } from "./permissionQuestionDetails";

type ToolCall = RequestPermissionRequest["toolCall"];

const details = (toolCall: Partial<ToolCall>) =>
  getPermissionQuestionDetails({
    sessionId: "chat",
    toolCall: { toolCallId: "a", ...toolCall },
    options: [],
  });

const text = (value: string): NonNullable<ToolCall["content"]>[number] => ({
  type: "content",
  content: { type: "text", text: value },
});

describe("what a question says", () => {
  it("has the whole command, its folder and why, as Codex sends it", () => {
    const command = `curl https://example.com \\\n  ${"x".repeat(5_000)}`;
    expect(
      details({
        title: `Run command · ${command}`,
        rawInput: { command, cwd: "/work" },
        content: [text("Needs the internet.")],
      }),
    ).toEqual({
      kind: "command",
      title: null,
      reasons: ["Needs the internet."],
      command,
      diffs: [],
      folder: "/work",
      rest: null,
    });
  });

  it("keeps the title when it is not the command", () => {
    expect(details({ title: "Bash", rawInput: { command: "ls" } }).title).toBe(
      "Bash",
    );
  });

  it("shows what the agent says a command is good for, and all that goes with it", () => {
    const { reasons, rest } = details({
      title: "Bash",
      rawInput: {
        command: "make",
        description: "Build it",
        run_in_background: true,
        sandbox: false,
        timeout: null,
      },
    });
    expect(reasons).toEqual(["Build it"]);
    expect(JSON.parse(rest ?? "")).toEqual({
      run_in_background: true,
      sandbox: false,
    });
  });

  it.each([
    [
      "Claude Code's Edit",
      {
        file_path: "/work/a.ts",
        old_string: "a",
        new_string: "b",
        replace_all: false,
      },
      [{ path: "/work/a.ts", oldText: "a", newText: "b" }],
    ],
    [
      "Claude Code's Write",
      { file_path: "/work/a.ts", content: "b" },
      [{ path: "/work/a.ts", oldText: null, newText: "b" }],
    ],
    [
      "Claude Code's MultiEdit",
      {
        file_path: "/work/a.ts",
        edits: [
          { old_string: "a", new_string: "b" },
          { old_string: "c", new_string: "d" },
        ],
      },
      [
        { path: "/work/a.ts", oldText: "a", newText: "b" },
        { path: "/work/a.ts", oldText: "c", newText: "d" },
      ],
    ],
    [
      "goose's edit",
      { path: "/work/a.ts", before: "a", after: "b" },
      [{ path: "/work/a.ts", oldText: "a", newText: "b" }],
    ],
  ])("puts the diff of %s together", (_name, rawInput, diffs) => {
    expect(details({ title: "Edit", rawInput })).toMatchObject({
      kind: "change",
      diffs,
      rest: null,
    });
  });

  it("says when the same change is made in more than one place", () => {
    const { rest } = details({
      rawInput: {
        file_path: "/work/a.ts",
        old_string: "a",
        new_string: "b",
        replace_all: true,
      },
    });
    expect(JSON.parse(rest ?? "")).toEqual({ replace_all: true });
  });

  it("does not show a part of a change as if it were all of it", () => {
    const rawInput = {
      file_path: "/work/a.ts",
      edits: [{ old_string: "a", new_string: "b" }, { something: "else" }],
    };
    const { diffs, kind, rest } = details({ rawInput });
    expect(kind).toBe("other");
    expect(diffs).toEqual([]);
    expect(JSON.parse(rest ?? "")).toEqual(rawInput);
  });

  it("prefers the diff an agent sends", () => {
    expect(
      details({
        content: [
          { type: "diff", path: "/work/a.ts", oldText: "a", newText: "b" },
          text("+++ /work/new.txt\nhello"),
        ],
        rawInput: {},
      }),
    ).toMatchObject({
      kind: "change",
      reasons: [],
      diffs: [
        { path: "/work/a.ts", oldText: "a", newText: "b" },
        { path: "/work/new.txt", oldText: null, newText: "hello" },
      ],
    });
  });

  it("knows no more than its name when Codex wants to change files", () => {
    expect(details({ title: "Edit files", rawInput: {} })).toEqual({
      kind: "other",
      title: "Edit files",
      reasons: [],
      command: null,
      diffs: [],
      folder: null,
      rest: null,
    });
  });

  it("shows everything of a step it does not know", () => {
    expect(
      JSON.parse(
        details({ rawInput: { url: "https://example.com" } }).rest ?? "",
      ),
    ).toEqual({ url: "https://example.com" });
    expect(JSON.parse(details({ rawInput: ["a"] }).rest ?? "")).toEqual(["a"]);
    // Older agents send the parts of a command one by one.
    expect(
      details({ rawInput: { command: ["bash", "-lc", "ls"] } }).rest,
    ).toContain('"ls"');
  });
});
