import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentStartRefusedError } from "@/shared/api/agentStartGuard";
import type { FileLike } from "@/shared/api/git";
import { lookBeforeAgentStarts } from "../LazyCodingHost";
import { type LocalWork, useLocalWork } from "../localWork";
import { askHere, mayStart, useQuestions } from "../mayStart";

const { getChangesLike } = vi.hoisted(() => ({ getChangesLike: vi.fn() }));
vi.mock("@/shared/api/git", () => ({
  getChangesLike,
  getGitState: async () => ({
    worktrees: [{ path: "/repos/app-worktrees/tide" }],
  }),
}));
vi.mock("@/shared/api/system", () => ({ pathExists: async () => true }));

const folder = "/repos/app-worktrees/tide";
const work: LocalWork = {
  productId: "boats",
  claim: "mine",
  repo: "harbour/app",
  repoFolder: "/repos/app",
  folder,
  branch: "hq/boats/tide",
  baseBranch: "trunk",
  sessionId: "s1",
  harness: "claude-acp",
};
const hook = (id: string): FileLike => ({
  path: ".claude/settings.json",
  added: 1,
  removed: 0,
  isDeleted: false,
  patch: `@@ -0,0 +1 @@\n+${id}`,
  id,
  isUntracked: true,
});
const start = () => mayStart({ workingDir: folder, sessionId: "s1" });
const question = () => useQuestions.getState().c1;
/** Waits until something is asked. */
const isAsked = (id: string) =>
  vi.waitFor(() =>
    expect(question()).toMatchObject({ isOpen: true, files: [{ id }] }),
  );

let stopAsking = () => {};
beforeEach(() => {
  localStorage.clear();
  useLocalWork.setState({ work: { c1: work } });
  useQuestions.setState({}, true);
  getChangesLike.mockReset().mockResolvedValue([hook("one")]);
  stopAsking = askHere();
});
afterEach(() => stopAsking());

describe("an agent that is about to start in the folder of a change", () => {
  it("waits until the person looked, and then starts without a new question", async () => {
    const started = vi.fn();
    const starting = start().then(started);
    await isAsked("one");
    expect(getChangesLike).toHaveBeenCalledWith(
      folder,
      "origin/trunk",
      expect.any(RegExp),
    );
    expect(started).not.toHaveBeenCalled();
    await question().give(true);
    await starting;
    expect(question()).toBeUndefined();
    await start();
  });

  it("does not start after “Not now”, and the same is not asked again", async () => {
    const starting = start();
    await isAsked("one");
    await question().give(false);
    await expect(starting).rejects.toThrow(AgentStartRefusedError);
    // A message that waits is tried again by itself.
    await expect(start()).rejects.toThrow("Look at them first");
    expect(question().isOpen).toBe(false);

    // Something else is another question.
    getChangesLike.mockResolvedValue([hook("two")]);
    const again = start();
    await isAsked("two");
    await question().give(true);
    await again;
  });

  it("asks two starts at once only one question, and lets neither pass with more than was shown", async () => {
    const first = start();
    await isAsked("one");
    const more = { ...hook("two"), path: ".envrc" };
    getChangesLike.mockResolvedValue([hook("one"), more]);
    const second = start();
    // Long enough for the second one to have looked.
    await new Promise((next) => setTimeout(next, 20));
    expect(question().files).toEqual([hook("one")]);
    await question().give(true);
    await vi.waitFor(() => expect(question()?.files).toEqual([more]));
    await question().give(true);
    await Promise.all([first, second]);
  });

  it("goes on without an answer when nothing is left to look at", async () => {
    const waiting = start();
    await isAsked("one");
    // The person agreed on the page of the change, or the file is gone.
    getChangesLike.mockResolvedValue([]);
    await start();
    expect(question()).toBeUndefined();
    await waiting;
    // Nobody said yes to anything.
    expect(useLocalWork.getState().work.c1.agreedTo).toBeUndefined();
  });

  it("does not start while HQ is not on the screen, where nobody can look", async () => {
    stopAsking();
    await expect(start()).rejects.toThrow("Look at them first");
    // Nobody said no, so back in HQ they are asked.
    expect(question()).toBeUndefined();
  });

  it("does not wait for ever when HQ leaves the screen", async () => {
    const starting = start();
    await isAsked("one");
    stopAsking();
    await expect(starting).rejects.toThrow(AgentStartRefusedError);
  });

  it("does not start when nobody can know what is in the folder", async () => {
    getChangesLike.mockRejectedValue(new Error("Git hung up"));
    await expect(start()).rejects.toThrow(/nobody knows.*Git hung up/);
  });
});

it("holds up no agent in any other folder, and does not even look", async () => {
  await lookBeforeAgentStarts({ workingDir: "/repos/app", sessionId: "x" });
  expect(getChangesLike).not.toHaveBeenCalled();
  const starting = lookBeforeAgentStarts({ workingDir: folder });
  await isAsked("one");
  await question().give(false);
  await expect(starting).rejects.toThrow(AgentStartRefusedError);
});

it("is asked from any window of the app, whatever that shows", async () => {
  vi.resetModules();
  window.__TAURI_INTERNALS__ = {};
  await import("../LazyCodingHost");
  const { beforeAgentStarts } = await import("@/shared/api/agentStartGuard");
  await expect(beforeAgentStarts({ workingDir: folder })).rejects.toThrow(
    "Look at them first",
  );
  await beforeAgentStarts({ workingDir: "/repos/app" });
  delete window.__TAURI_INTERNALS__;
});
