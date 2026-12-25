import { beforeEach, describe, expect, it } from "vitest";
import {
  changeWork,
  forgetWork,
  keepHow,
  keepRepoFolder,
  keepWork,
  type LocalWork,
  useLocalWork,
  workOfSession,
  workOn,
} from "../localWork";

const work: LocalWork = {
  productId: "boats",
  claim: "mine",
  repo: "harbour/app",
  repoFolder: "/repos/app",
  folder: "/repos/app-worktrees/tide",
  branch: "hq/boats/tide",
  sessionId: "s1",
  harness: "claude-acp",
};
const stored = () =>
  JSON.parse(localStorage.getItem("bolster-hq:code:v1") ?? "{}").state;

beforeEach(() => {
  localStorage.clear();
  useLocalWork.setState({ repoFolders: {}, work: {}, last: null });
});

describe("what only this computer knows", () => {
  it("is still there after HQ was closed, also what was typed and not sent", async () => {
    keepRepoFolder("harbour/app", "/repos/app");
    keepHow({ harness: "codex-acp", mode: "edits" });
    const words = { title: "Tide", what: "The map shows it", tryIt: "" };
    keepWork("c1", work);
    changeWork("c1", { words });
    const before = stored();
    useLocalWork.setState({ repoFolders: {}, work: {}, last: null });
    localStorage.setItem(
      "bolster-hq:code:v1",
      JSON.stringify({ state: before, version: 0 }),
    );

    await useLocalWork.persist.rehydrate();

    expect(workOn("c1")).toEqual({ ...work, words });
    expect(useLocalWork.getState().repoFolders).toEqual({
      "harbour/app": "/repos/app",
    });
    expect(useLocalWork.getState().last?.harness).toBe("codex-acp");
  });

  it("starts empty when what was stored cannot be read", async () => {
    localStorage.setItem("bolster-hq:code:v1", "{not json");
    await useLocalWork.persist.rehydrate();
    expect(useLocalWork.getState().work).toEqual({});
  });

  it("changes one change and leaves the others alone", () => {
    keepWork("c1", work);
    keepWork("c2", { ...work, sessionId: "s2" });
    changeWork("c1", { claim: "", unsent: undefined });
    expect(workOn("c1")?.claim).toBe("");
    expect(workOn("c2")?.claim).toBe("mine");
  });

  it("does not bring back work that was taken away meanwhile", () => {
    keepWork("c1", work);
    forgetWork("c1");
    changeWork("c1", { folder: "/somewhere" });
    expect(workOn("c1")).toBeUndefined();
  });

  it("knows which change a conversation is about", () => {
    keepWork("c1", work);
    expect(workOfSession("s1")).toMatchObject({
      changeId: "c1",
      productId: "boats",
    });
    expect(workOfSession("a chat of classic Berd")).toBeNull();
  });
});
