import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeWork,
  forgetWork,
  keepHow,
  keepRepoFolder,
  keepWork,
  type LocalWork,
  useLocalWork,
  workAt,
  workOfSession,
  workOn,
} from "../localWork";

const { links, follow } = vi.hoisted(() => {
  const links = new Map<string, string>();
  return {
    links,
    /** As the app does it: only for what is in one of the folders, else it is an error. */
    follow: vi.fn(
      async ({ path }: { path: string; allowedRoots: string[] }) => {
        const real = links.get(path);
        if (!real) throw new Error("Path is outside");
        return { path: real };
      },
    ),
  };
});
vi.mock("@/shared/api/pathResolver", () => ({
  canonicalizeAuthorizedWorkspaceDirectory: follow,
}));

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

const at = async (workingDir?: string, sessionId?: string) =>
  (await workAt({ workingDir, sessionId }))?.changeId;

beforeEach(() => {
  localStorage.clear();
  links.clear();
  follow.mockClear();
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

  it("knows in whose folder an agent starts, whoever began to talk", async () => {
    keepWork("c0", { ...work, folder: "", sessionId: "" });
    keepWork("c1", work);
    expect(await at(work.folder)).toBe("c1");
    expect(await at(`${work.folder}/server`, "a chat of Berd")).toBe("c1");
    expect(await at(`${work.folder}-2`)).toBeUndefined();
    // The person's own copy, and a conversation that moved out of the folder.
    expect(await at(work.repoFolder)).toBeUndefined();
    expect(await at("/somewhere", "s1")).toBeUndefined();
    expect(await at(undefined, "s1")).toBe("c1");
    expect(await at()).toBeUndefined();
  });

  it("knows the folder however it is written", async () => {
    keepWork("c1", work);
    expect(await at("/repos//app-worktrees/tide/")).toBe("c1");
    expect(await at("/repos/app/../app-worktrees/tide")).toBe("c1");
    // The computer takes both for the same.
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Macintosh");
    expect(await at("/Repos/App-worktrees/Tide")).toBe("c1");
    vi.restoreAllMocks();
  });

  it("asks the computer where a link leads, and only while something is coded here", async () => {
    links.set("/Users/ada/tide", work.folder);
    expect(await at("/Users/ada/tide")).toBeUndefined();
    expect(follow).not.toHaveBeenCalled();
    keepWork("c1", work);
    expect(await at("/Users/ada/tide")).toBe("c1");
    expect(follow).toHaveBeenCalledExactlyOnceWith({
      path: "/Users/ada/tide",
      allowedRoots: [work.folder],
    });
  });

  it("knows the real place of a folder that was kept through a link", async () => {
    const real = "/Volumes/code/app-worktrees/tide";
    links.set(real, real);
    links.set(`${real}/src`, `${real}/src`);
    links.set(work.folder, real);
    keepWork("c0", { ...work, folder: "" });
    keepWork("c1", work);
    expect(await at(real)).toBe("c1");
    expect(await at(`${real}/src`)).toBe("c1");
  });

  it("knows it in a window that was open before the change began", async () => {
    keepWork("c1", work);
    const kept = localStorage.getItem("bolster-hq:code:v1") ?? "";
    useLocalWork.setState({ work: {} });
    localStorage.setItem("bolster-hq:code:v1", kept);
    expect(await at(work.folder)).toBe("c1");
  });
});
