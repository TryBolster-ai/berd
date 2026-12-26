/**
 * How much an agent asks the person before it does something on their computer.
 *
 * - `ask`: before it changes a file and before it runs a command.
 * - `edits`: changing files is fine, risky steps are asked. With Codex, that
 *   is every step that leaves the folder or needs the internet; commands that
 *   stay inside the folder run without a question.
 * - `risky`: changing files and safe commands are fine, only risky or
 *   irreversible steps are asked (Claude Code and Antigravity `auto`).
 * - `plan`: it reads and answers, and changes nothing.
 * - `auto`: it never asks. Every chat that nobody set to anything else.
 */
export type PermissionMode = "ask" | "edits" | "risky" | "plan" | "auto";

export const PERMISSION_MODES: readonly PermissionMode[] = [
  "ask",
  "edits",
  "risky",
  "plan",
  "auto",
];

/** What goose calls its modes. It passes them on to the agent in the agent's own words. */
export type GooseMode =
  | "approve"
  | "smart_approve"
  | "risky_approve"
  | "chat"
  | "auto";

/**
 * What each agent can really do, and which of goose's modes gets it there.
 *
 * One table for all agents would be simpler and untrue: goose has a mode for
 * every wish, but what comes out of it is up to the agent. A mode that is
 * missing here can not be had with that agent. Codex was tried for real
 * (1.10.0); the others are read from the code of goose and of their bridges.
 *
 * - Claude Code and Antigravity have an `auto` mode in between (`risky_approve`)
 *   that lets safe commands run and asks only before risky or irreversible steps;
 *   when an account or model does not offer `auto`, goose falls back to stricter
 *   modes and never to silent bypass.
 * - Codex always works inside the folder without asking, so "ask" can not be
 *   had. Its own "edits" mode (`smart_approve`) lets Codex decide about the
 *   risky steps by itself; only `approve` brings them to the person. In
 *   goose's `chat` it says that it is not allowed to write, and writes.
 * - Copilot and Amp ask in both modes about the same things, so files are not
 *   an exception there. Amp has no way of only planning.
 * - Cursor and Pi never ask.
 * - Goose itself asks about every tool; files are not an exception either.
 */
const MODES_BY_HARNESS: Record<
  string,
  Partial<Record<PermissionMode, GooseMode>>
> = {
  "bolster-hq": {
    ask: "approve",
    edits: "smart_approve",
    risky: "risky_approve",
    plan: "chat",
    auto: "auto",
  },
  goose: { ask: "approve", plan: "chat", auto: "auto" },
  "claude-acp": {
    ask: "approve",
    edits: "smart_approve",
    risky: "risky_approve",
    plan: "chat",
    auto: "auto",
  },
  "antigravity-acp": {
    ask: "approve",
    edits: "smart_approve",
    risky: "risky_approve",
    plan: "chat",
    auto: "auto",
  },
  "codex-acp": { edits: "approve", auto: "auto" },
  "copilot-acp": { ask: "approve", plan: "chat", auto: "auto" },
  "amp-acp": { ask: "approve", auto: "auto" },
  "cursor-agent": { auto: "auto" },
  "pi-acp": { auto: "auto" },
};

/** Anything that is not an agent of its own is a model that goose itself works with. */
function modesOf(harnessId: string) {
  return MODES_BY_HARNESS[harnessId] ?? MODES_BY_HARNESS.goose;
}

/** The choices that mean something with this agent, the most careful first. */
export function permissionModesFor(harnessId: string): PermissionMode[] {
  const modes = modesOf(harnessId);
  return PERMISSION_MODES.filter((mode) => modes[mode] !== undefined);
}

/**
 * What the person gets from this agent when they choose `mode`, or null when
 * the agent has nothing that comes close.
 *
 * "ask", "edits" and "risky" stand in for each other because all three bring
 * risky steps to the person (preferring the closest stricter mode when `risky`
 * is absent). Nothing stands in for "plan", and nothing that asks is ever
 * replaced by "auto".
 */
export function permissionModeGiven(
  harnessId: string,
  mode: PermissionMode,
): PermissionMode | null {
  const modes = modesOf(harnessId);
  if (modes[mode]) return mode;
  if (mode === "risky") return modes.edits ? "edits" : modes.ask ? "ask" : null;
  if (mode === "ask" && modes.edits) return "edits";
  if (mode === "edits" && modes.ask) return "ask";
  return null;
}

/** The mode of goose that makes this agent behave like that, or null when none does. */
export function gooseModeFor(
  harnessId: string,
  mode: PermissionMode,
): GooseMode | null {
  const given = permissionModeGiven(harnessId, mode);
  return given ? (modesOf(harnessId)[given] ?? null) : null;
}
