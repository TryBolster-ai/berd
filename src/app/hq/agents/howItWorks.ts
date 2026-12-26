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

/** How much thought the model spends before answering. `undefined` leaves the model's own
    default untouched; when set, HQ picks the closest level the chosen model offers. */
export type EffortChoice = "low" | "medium" | "high" | "max";

export const EFFORTS: Record<
  EffortChoice | "default",
  { name: string; help: string }
> = {
  default: {
    name: "Default effort",
    help: "What the model picks by itself",
  },
  low: {
    name: "Low effort",
    help: "Thinks less, answers sooner",
  },
  medium: {
    name: "Medium effort",
    help: "Balanced for everyday changes",
  },
  high: {
    name: "High effort",
    help: "Thinks through harder steps",
  },
  max: {
    name: "Max effort",
    help: "As much thought as the model offers",
  },
};

/** Match an effort wish onto one of the option ids a session actually advertises. Returns
    null when the model has no matching level so HQ never sends a value the bridge rejects. */
export function resolveEffortOptionId(
  wanted: EffortChoice | undefined,
  options: ReadonlyArray<{ id: string }>,
): string | null {
  if (!wanted || options.length === 0) return null;
  const find = (candidates: readonly string[]) => {
    for (const candidate of candidates) {
      const hit = options.find(
        (opt) => opt.id.toLowerCase() === candidate.toLowerCase(),
      );
      if (hit) return hit.id;
    }
    return null;
  };
  switch (wanted) {
    case "low":
      return find(["low", "minimal", "quick"]);
    case "medium":
      return find(["medium", "med", "balanced", "normal"]);
    case "high":
      return find(["high", "deep"]);
    case "max":
      return find(["max", "xhigh", "extra", "maximum", "high"]);
  }
}

/** Which agent does the work, how much it asks, and how hard it thinks. Its model is kept
    by the app itself, one for each agent, so that a chat in classic Berd begins with the
    same one. */
export interface HowItWorks {
  harness: string;
  mode: PermissionMode;
  effort?: EffortChoice;
}

/** The built-in company-wide coding harness, chosen first while nobody picked another.
    It used to default to `CLAUDE_CODE`, which required a separate local install and sign-in. */
export const BOLSTER_HQ = "bolster-hq";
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
  risky: {
    name: "Asks when it is risky",
    help: "It changes files and runs safe commands, and asks before risky steps",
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
    something else. It used to begin on `edits`, which asked on every safe command in Claude
    Code and Antigravity; now it begins on `risky` ("Asks when it is risky") where offered,
    and falls back to stricter modes — never to never asking unless the agent cannot ask at
    all, and then the page says so. */
export function modeFor(
  harness: string,
  wanted: PermissionMode = "risky",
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
