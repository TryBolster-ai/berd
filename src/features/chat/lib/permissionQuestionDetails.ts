import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { fileDiffFromContent } from "@/features/chat/lib/fileDiff";
import type { FileDiff } from "@/shared/types/messages";

/** What a person has to know before they say yes, as far as the agent tells. */
export interface PermissionQuestionDetails {
  /** `other` is everything that is neither a command nor a change of a file. */
  kind: "command" | "change" | "other";
  /** What the agent calls the step, unless that only repeats the command. */
  title: string | null;
  /** Why it wants to, or what it is good for, in the agent's words. */
  reasons: string[];
  /** The whole command, never a part of it. */
  command: string | null;
  diffs: FileDiff[];
  /** Where the command runs, when the agent says so. */
  folder: string | null;
  /** Everything else that goes along with the step, so that nothing is hidden. */
  rest: string | null;
}

type Input = Record<string, unknown>;

function isRecord(value: unknown): value is Input {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const text = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

const COMMAND_KEYS = ["command", "cmd", "script"];

/**
 * The ways agents say that they want to change a file. goose passes on what
 * the tool was called with and leaves the diff out, so it is put together
 * again from that: Claude Code's Write, Edit and MultiEdit, and the write and
 * edit of goose itself. Codex does not say what it wants to change.
 */
function changeFromInput(
  input: Input,
): { diffs: FileDiff[]; keys: string[] } | null {
  const pathKey = ["file_path", "path"].find((key) => text(input[key]));
  const path = pathKey ? text(input[pathKey]) : null;
  if (!pathKey || !path) return null;

  for (const [oldKey, newKey] of [
    ["old_string", "new_string"],
    ["before", "after"],
  ]) {
    const oldText = text(input[oldKey]);
    const newText = text(input[newKey]);
    if (oldText !== null && newText !== null) {
      // Only worth a word when the change is made in more than one place.
      const once = input.replace_all === false ? ["replace_all"] : [];
      return {
        diffs: [{ path, oldText, newText }],
        keys: [pathKey, oldKey, newKey, ...once],
      };
    }
  }
  if (Array.isArray(input.edits)) {
    const diffs = input.edits.flatMap((edit: unknown): FileDiff[] => {
      if (!isRecord(edit)) return [];
      const oldText = text(edit.old_string);
      const newText = text(edit.new_string);
      return oldText === null || newText === null
        ? []
        : [{ path, oldText, newText }];
    });
    // Half of a change would look like all of it.
    return diffs.length > 0 && diffs.length === input.edits.length
      ? { diffs, keys: [pathKey, "edits"] }
      : null;
  }
  const content = text(input.content);
  return content === null
    ? null
    : {
        diffs: [{ path, oldText: null, newText: content }],
        keys: [pathKey, "content"],
      };
}

function describeRest(input: Input, shown: string[]): string | null {
  const rest = Object.entries(input).filter(
    ([key, value]) =>
      !shown.includes(key) && value !== undefined && value !== null,
  );
  return rest.length > 0
    ? JSON.stringify(Object.fromEntries(rest), null, 2)
    : null;
}

export function getPermissionQuestionDetails({
  toolCall,
}: RequestPermissionRequest): PermissionQuestionDetails {
  const { content, rawInput } = toolCall;
  const input = isRecord(rawInput) ? rawInput : {};
  const title = toolCall.title?.trim() || null;
  const sentDiffs = (content ?? []).flatMap(
    (item) => fileDiffFromContent(item) ?? [],
  );
  const reasons = (content ?? []).flatMap((item) =>
    item.type === "content" &&
    item.content.type === "text" &&
    item.content.text.trim() &&
    !fileDiffFromContent(item)
      ? [item.content.text.trim()]
      : [],
  );

  const commandKey = COMMAND_KEYS.find((key) => text(input[key])?.trim());
  if (commandKey) {
    const command = text(input[commandKey]) ?? "";
    const description = text(input.description)?.trim();
    return {
      kind: "command",
      title: title?.includes(command.trim()) ? null : title,
      reasons: description ? [description, ...reasons] : reasons,
      command,
      diffs: sentDiffs,
      folder: text(input.cwd),
      rest: describeRest(input, [commandKey, "cwd", "description"]),
    };
  }

  const change =
    sentDiffs.length > 0
      ? { diffs: sentDiffs, keys: [] }
      : changeFromInput(input);
  return {
    kind: change ? "change" : "other",
    title,
    reasons,
    command: null,
    diffs: change?.diffs ?? [],
    folder: null,
    rest:
      // A value that is not a list of names and values is shown as it is.
      isRecord(rawInput) || rawInput === undefined || rawInput === null
        ? describeRest(input, change?.keys ?? [])
        : JSON.stringify(rawInput, null, 2),
  };
}
