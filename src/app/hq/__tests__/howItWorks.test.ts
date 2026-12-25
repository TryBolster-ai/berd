import { describe, expect, it } from "vitest";
import { helpFor, MODES, modeFor, neverAsks } from "../agents/howItWorks";

describe("how much an agent asks", () => {
  it("lets it change files in its folder and asks for the rest at first", () => {
    expect(modeFor("claude-acp")).toBe("edits");
    expect(modeFor("codex-acp")).toBe("edits");
  });

  it("asks about everything where files can not be an exception", () => {
    expect(modeFor("copilot-acp")).toBe("ask");
    expect(modeFor("goose", "edits")).toBe("ask");
  });

  it("keeps what the person picked where the agent can do it", () => {
    expect(modeFor("claude-acp", "plan")).toBe("plan");
    expect(modeFor("claude-acp", "auto")).toBe("auto");
  });

  it("never stops asking because another agent was picked", () => {
    expect(modeFor("codex-acp", "plan")).toBe("edits");
    expect(modeFor("amp-acp", "plan")).toBe("ask");
  });

  it("only begins without asking where the agent has no way to ask", () => {
    expect(modeFor("cursor-agent", "ask")).toBe("auto");
    expect(neverAsks("cursor-agent")).toBe(true);
    expect(neverAsks("claude-acp")).toBe(false);
  });

  it("says that Codex also runs commands in its folder", () => {
    expect(helpFor("codex-acp", "edits")).toContain("run commands");
    expect(helpFor("claude-acp", "edits")).toBe(MODES.edits.help);
  });
});
