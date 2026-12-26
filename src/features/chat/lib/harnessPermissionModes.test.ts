import { describe, expect, it } from "vitest";
import {
  gooseModeFor,
  PERMISSION_MODES,
  permissionModeGiven,
  permissionModesFor,
} from "./harnessPermissionModes";

const HARNESSES = [
  "goose",
  "claude-acp",
  "antigravity-acp",
  "codex-acp",
  "copilot-acp",
  "amp-acp",
  "cursor-agent",
  "pi-acp",
];

describe("what each agent can do", () => {
  it.each([
    ["goose", ["ask", "plan", "auto"]],
    ["claude-acp", ["ask", "edits", "risky", "plan", "auto"]],
    ["antigravity-acp", ["ask", "edits", "risky", "plan", "auto"]],
    ["codex-acp", ["edits", "auto"]],
    ["copilot-acp", ["ask", "plan", "auto"]],
    ["amp-acp", ["ask", "auto"]],
    ["cursor-agent", ["auto"]],
    ["pi-acp", ["auto"]],
  ])("offers with %s only what it really has", (harnessId, modes) => {
    expect(permissionModesFor(harnessId)).toEqual(modes);
  });

  it("treats a model that goose itself works with like goose", () => {
    expect(permissionModesFor("anthropic")).toEqual(
      permissionModesFor("goose"),
    );
  });

  it("brings the risky steps of Codex to the person, not to Codex", () => {
    // goose's "smart_approve" would let Codex decide by itself.
    expect(gooseModeFor("codex-acp", "edits")).toBe("approve");
    expect(gooseModeFor("codex-acp", "ask")).toBe("approve");
  });

  it("says that Codex edits files without asking even when it was set to ask", () => {
    expect(permissionModeGiven("codex-acp", "ask")).toBe("edits");
  });

  it("does not pretend that an agent only plans when it would change files", () => {
    for (const harnessId of ["codex-acp", "amp-acp", "cursor-agent"]) {
      expect(gooseModeFor(harnessId, "plan")).toBeNull();
    }
  });

  it("never falls back to an agent that does not ask", () => {
    for (const harnessId of HARNESSES) {
      for (const mode of PERMISSION_MODES.filter((mode) => mode !== "auto")) {
        expect(gooseModeFor(harnessId, mode)).not.toBe("auto");
        expect(permissionModeGiven(harnessId, mode)).not.toBe("auto");
      }
    }
  });
});
