import {
  type PermissionMode,
  permissionModeGiven,
  permissionModesFor,
} from "@/features/chat/lib/harnessPermissionModes";
import {
  normalizeSessionExecutionTarget,
  type SessionExecutionTarget,
} from "@/features/chat/lib/sessionExecutionTarget";
import { resolveSupportedSessionModelPreference } from "@/features/providers/lib/resolveSessionModelPreference";

/** Which agent does the work and how much it asks. Its model is kept by the app itself, one
    for each agent, so that a chat in classic Berd begins with the same one. */
export interface HowItWorks {
  harness: string;
  mode: PermissionMode;
}

/** The first choice, while nobody picked another. */
export const CLAUDE_CODE = "claude-acp";

export const MODES: Record<PermissionMode, { name: string; help: string }> = {
  ask: {
    name: "Asks before each step",
    help: "It asks before it changes a file or runs a command",
  },
  edits: {
    name: "Changes files, asks for the rest",
    help: "It may change files in its folder and asks before risky steps",
  },
  plan: {
    name: "Only plans",
    help: "It reads and answers, and changes nothing",
  },
  auto: {
    name: "Never asks",
    help: "It does everything by itself, with your rights on this computer",
  },
};

/** What a choice means with this agent. They do not all do the same with it: where only
    some steps are asked for, a person has to know which. */
export const helpFor = (harness: string, mode: PermissionMode) =>
  harness === "codex-acp" && mode === "edits"
    ? "It may change files and run commands in its folder, and asks before anything beyond"
    : MODES[mode].help;

/** How much an agent asks when the person has not said, or said it for an agent that can do
    something else. What comes closest to a choice is the chat's own rule. Here is only
    where an agent begins that has nothing like it: with the most careful it can do. Only
    one that cannot ask at all begins with never asking, and then the page says so. */
export function modeFor(
  harness: string,
  wanted: PermissionMode = "edits",
): PermissionMode {
  return permissionModeGiven(harness, wanted) ?? permissionModesFor(harness)[0];
}

export const neverAsks = (harness: string) =>
  permissionModesFor(harness).every((mode) => mode === "auto");

/** The agent with the model that was picked for it last, in the way the chat wants it. */
export async function targetOf(
  harness: string,
): Promise<SessionExecutionTarget> {
  const { providerId, modelId, modelName } =
    await resolveSupportedSessionModelPreference(harness);
  return normalizeSessionExecutionTarget({
    harnessId: harness,
    ...(modelId && { modelProviderId: providerId, modelId, modelName }),
  });
}
