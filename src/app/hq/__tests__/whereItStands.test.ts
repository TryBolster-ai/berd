import { describe, expect, it } from "vitest";
import { change } from "@/features/bolster-hq/products/__tests__/examples";
import type { ChangeStatus } from "@/features/bolster-hq/products/types";
import type { LocalWork } from "../localWork";
import type { Preparing } from "../startWork";
import { whereItStands } from "../work/whereItStands";
import { statusWords } from "../work/words";

const work = { claim: "mine" } as LocalWork;
const mine = { personId: "ada", harness: "claude-acp" };
const check = (state: "ok" | "problem" | "waiting") => ({
  id: "tests",
  text: "",
  detail: "",
  state,
});
const stands = (status: ChangeStatus, over = {}, local = work) =>
  whereItStands(change({ status, coder: mine, ...over }), local, "ada");

describe("where a change stands, seen from this computer", () => {
  it("follows it from here until people have it", () => {
    expect(stands("coding")).toBe("here");
    expect(stands("building", { checks: [check("waiting")] })).toBe("tests");
    expect(stands("ready", { checks: [check("ok")] })).toBe("ready");
    expect(stands("ready", { checks: [check("problem")] })).toBe("problems");
    expect(stands("stuck")).toBe("stopped");
    expect(stands("merged")).toBe("merged");
    expect(stands("live")).toBe("live");
    expect(stands("dropped")).toBe("dropped");
  });

  it("says that somebody else has it, or the same person on another computer", () => {
    const cole = { personId: "cole", harness: "codex-acp" };
    expect(stands("coding", { coder: cole })).toBe("elsewhere");
    expect(stands("ready", { coder: cole })).toBe("elsewhere");
    expect(stands("building", { coder: null })).toBe("elsewhere");
    expect(stands("coding", {}, { ...work, claim: "" })).toBe("elsewhere");
  });

  it("does not matter any more who had it once it is over", () => {
    expect(stands("merged", { coder: null })).toBe("merged");
  });
});

describe("the words for how it goes, in the list and on its page", () => {
  const says = (over: Partial<Parameters<typeof statusWords>[0]>) =>
    statusWords({ work, agent: "idle", standing: "here", ...over });
  const failed = (failure: Partial<Preparing["failure"]>): Preparing => ({
    words: "Show the tide",
    step: "folder",
    failure: { title: "It failed", detail: "", needsSignIn: false, ...failure },
  });

  it("begins with what is missing before an agent has it", () => {
    const unsent = { ...work, unsent: "Show the tide" };
    expect(says({ work: unsent, preparing: failed({}) })).toBe("It failed");
    expect(says({ work: unsent, preparing: failed({ runs: [] }) })).toBe(
      "Look at its files first",
    );
    expect(
      says({ work: unsent, preparing: { ...failed({}), failure: null } }),
    ).toBe("Getting it ready");
    expect(says({ work: unsent })).toBe("Not started");
  });

  it("then says what happens at the moment, and only then how far it is", () => {
    expect(says({ parcel: { step: "sending" } })).toBe("Sending");
    const parcel = { failure: "A check failed" };
    expect(says({ parcel, agent: "working" })).toBe("Working");
    expect(says({ parcel, agent: "waiting" })).toBe("Waits for your answer");
    expect(says({ parcel })).toBe("It was not sent");
    expect(says({ standing: "tests" })).toBe("Tests are running");
    expect(says({})).toBe("Your turn");
    expect(says({ standing: null })).toMatch(/^HQ does not show/);
  });

  it("forgets what was missing or went wrong once it is over", () => {
    const unsent = { ...work, unsent: "Show the tide" };
    expect(says({ work: unsent, standing: "dropped" })).toBe("Dropped");
    expect(says({ parcel: { failure: "No answer" }, standing: "merged" })).toBe(
      "Merged",
    );
    expect(says({ agent: "working", standing: "merged" })).toBe("Working");
  });

  it("says who has it, and not that sending failed for that", () => {
    const parcel = { failure: "Somebody else went on with it", isLost: true };
    expect(says({ parcel, standing: "elsewhere" })).toBe(
      "Goes on somewhere else",
    );
  });
});
