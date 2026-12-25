import { beforeEach, describe, expect, it, vi } from "vitest";
import { type LocalWork, useLocalWork } from "../localWork";
import {
  changesIn,
  copyOf,
  filesLike,
  linesOf,
  makeWorkFolder,
  neverSent,
} from "../workFolder";

const { git, pathExists } = vi.hoisted(() => ({
  git: {
    getGitState: vi.fn(),
    createWorktree: vi.fn(),
    removeWorktree: vi.fn(),
    getChangesSince: vi.fn(),
    getChangesLike: vi.fn(),
    repairWorktree: vi.fn(),
  },
  pathExists: vi.fn(),
}));
vi.mock("@/shared/api/git", () => git);
vi.mock("@/shared/api/system", () => ({ pathExists }));

const branch = "hq/boats/show-the-tide-1a2b3c";
const wanted = { branch, baseBranch: "main", isPushed: false };
const main = { path: "/repos/app", branch: "my-own-work", isMain: true };
const made = "/repos/app-worktrees/show-the-tide-1a2b3c";
const mine = { path: made, branch, isMain: false };
const state = (extra: object) =>
  git.getGitState.mockResolvedValue({
    worktrees: [main],
    localBranches: ["my-own-work"],
    ...extra,
  });

beforeEach(() => {
  vi.clearAllMocks();
  git.createWorktree.mockResolvedValue({ path: made, branch });
});

describe("the folder an agent works in", () => {
  it("is new and begins with the newest code", async () => {
    state({});
    expect(await makeWorkFolder("/repos/app", wanted)).toBe(made);
    expect(git.createWorktree).toHaveBeenCalledExactlyOnceWith(
      "/repos/app",
      "show-the-tide-1a2b3c",
      branch,
      true,
      "origin/main",
    );
  });

  it("begins with what somebody sent before", async () => {
    state({});
    await makeWorkFolder("/repos/app", { ...wanted, isPushed: true });
    expect(git.createWorktree.mock.calls[0][4]).toBe(`origin/${branch}`);
  });

  it("goes on from the branch that is still here, which may hold more", async () => {
    state({ localBranches: ["my-own-work", branch] });
    await makeWorkFolder("/repos/app", { ...wanted, isPushed: true });
    expect(git.createWorktree).toHaveBeenCalledWith(
      "/repos/app",
      "show-the-tide-1a2b3c",
      branch,
      false,
      undefined,
    );
  });

  it("is the one that is there, with everything in it", async () => {
    state({ worktrees: [main, mine], localBranches: [branch] });
    pathExists.mockResolvedValue(true);
    expect(await makeWorkFolder("/repos/app", wanted)).toBe(made);
    expect(git.createWorktree).not.toHaveBeenCalled();
    expect(git.removeWorktree).not.toHaveBeenCalled();
  });

  it("is made again after somebody deleted it", async () => {
    state({ worktrees: [main, mine], localBranches: [branch] });
    pathExists.mockResolvedValue(false);
    expect(await makeWorkFolder("/repos/app", wanted)).toBe(made);
    expect(git.removeWorktree).toHaveBeenCalledWith("/repos/app", made, true);
    expect(git.createWorktree).toHaveBeenCalledOnce();
  });

  it("is never the person's own copy, even with that branch open in it", async () => {
    state({ worktrees: [{ ...main, branch }], localBranches: [branch] });
    pathExists.mockResolvedValue(true);
    await expect(makeWorkFolder("/repos/app", wanted)).rejects.toThrow(
      "Open another branch there first",
    );
    expect(git.createWorktree).not.toHaveBeenCalled();
    expect(git.removeWorktree).not.toHaveBeenCalled();
  });

  it.each([
    [
      `git worktree add -b ${branch} ${made} origin/main failed: Preparing worktree (new branch '${branch}')\nfatal: invalid reference: origin/main`,
      "invalid reference: origin/main",
    ],
    [
      `git worktree add ${made} ${branch} failed: fatal: '${branch}' is already used by worktree at '/repos/app-worktrees/other'`,
      `'${branch}' is already used by folder at '/repos/app-worktrees/other'`,
    ],
    [`Worktree path already exists: ${made}`, `Folder already exists: ${made}`],
  ])("says only why it was not made, without Git's name for it", async (said, why) => {
    state({});
    git.createWorktree.mockRejectedValue(said);
    await expect(makeWorkFolder("/repos/app", wanted)).rejects.toThrow(
      new Error(why),
    );
  });
});

describe("the copy of the repo that counts for a change", () => {
  const work = {
    repo: "harbour/app",
    repoFolder: "/repos/app",
    folder: made,
    sent: "abc",
  } as LocalWork;
  /** What is on this computer, and where the person said that the copy is. */
  const computer = (places: string[], picked?: string) => {
    pathExists.mockImplementation(async (path) => places.includes(path));
    useLocalWork.setState({
      repoFolders: picked ? { "harbour/app": picked } : {},
    });
    git.repairWorktree.mockResolvedValue(undefined);
    state({ worktrees: [main, mine] });
  };

  it("is the one its folder was made beside, also when another was picked since", async () => {
    computer(["/repos/app", "/code/app", made], "/code/app");
    expect(await copyOf(work)).toEqual({
      repoFolder: "/repos/app",
      folder: made,
    });
    expect(git.repairWorktree).not.toHaveBeenCalled();
  });

  it("is the one that was picked after it moved, and is told of the folder", async () => {
    computer(["/code/app", made], "/code/app");
    expect(await copyOf(work)).toEqual({
      repoFolder: "/code/app",
      folder: made,
    });
    expect(git.repairWorktree).toHaveBeenCalledWith("/code/app", made);
  });

  it("finds the folder that was moved along with it", async () => {
    const along = "/code/app-worktrees/show-the-tide-1a2b3c";
    computer(["/code/app", along], "/code/app");
    expect(await copyOf(work)).toEqual({
      repoFolder: "/code/app",
      folder: along,
    });
    expect(git.repairWorktree).toHaveBeenCalledWith("/code/app", along);
  });

  it("is not one that was cloned again in the place of the old one", async () => {
    computer(["/repos/app", made], "/repos/app");
    state({});
    git.repairWorktree.mockRejectedValue("error: unable to locate repository");
    await expect(copyOf(work)).rejects.toThrow(
      // The folder stays when the change is taken off, and would be in the way.
      `The folder ${made} belongs to your old copy of harbour/app and does not work with /repos/app. Take this change off this computer, delete that folder, then start it again`,
    );
    // There is nothing to bring together once the folder is gone too.
    computer(["/repos/app"]);
    state({});
    expect(await copyOf(work)).toEqual({
      repoFolder: "/repos/app",
      folder: made,
    });
  });

  it("is still the same one when Git cannot say what it knows", async () => {
    computer(["/repos/app", made]);
    git.getGitState.mockRejectedValue("Git status timed out");
    expect(await copyOf(work)).toEqual({
      repoFolder: "/repos/app",
      folder: made,
    });
    // Which changes nothing where all is well.
    expect(git.repairWorktree).toHaveBeenCalledWith("/repos/app", made);
  });

  it("needs no folder yet", async () => {
    computer(["/code/app", "/code"], "/code/app");
    expect(await copyOf({ ...work, folder: "" })).toEqual({
      repoFolder: "/code/app",
      folder: "",
    });
    expect(git.repairWorktree).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    "/repos/app",
    "/gone/too",
  ])("says that it has to be picked again when the one that is known is %s", async (picked) => {
    computer([made], picked);
    await expect(copyOf(work)).rejects.toThrow(
      "Your copy of harbour/app is no longer at /repos/app. Pick it again",
    );
  });

  it("is not another one, which never knew the folder", async () => {
    computer(["/code/app", made], "/code/app");
    git.repairWorktree.mockRejectedValue("fatal: .git file broken");
    await expect(copyOf(work)).rejects.toThrow(
      `The folder ${made} belongs to your old copy of harbour/app`,
    );
  });

  it("is looked for when Git cannot read the folder, which is then read again", async () => {
    computer(["/code/app", made], "/code/app");
    for (const [look, since] of [
      [changesIn, "origin/main"],
      [neverSent, "abc"],
    ] as const) {
      git.getChangesSince.mockReset();
      git.getChangesSince.mockRejectedValueOnce("fatal: not a git repository");
      git.getChangesSince.mockResolvedValueOnce([]);
      expect(await look(work, "main")).toEqual([]);
      expect(git.repairWorktree).toHaveBeenLastCalledWith("/code/app", made);
      expect(git.getChangesSince).toHaveBeenLastCalledWith(made, since);
    }
  });

  it("is looked for as well when the files that run by themselves cannot be read", async () => {
    computer(["/code/app", made], "/code/app");
    git.getChangesLike.mockRejectedValueOnce("fatal: not a git repository");
    git.getChangesLike.mockResolvedValueOnce([]);
    const like = /[.]envrc$/;
    expect(await filesLike({ ...work, baseBranch: "trunk" }, like)).toEqual([]);
    expect(git.getChangesLike).toHaveBeenLastCalledWith(
      made,
      "origin/trunk",
      like,
    );
  });

  it("is not to blame when it is where it was", async () => {
    computer(["/repos/app", made]);
    git.getChangesSince.mockRejectedValue("“origin/main” is not known here");
    await expect(changesIn(work, "main")).rejects.toBe(
      "“origin/main” is not known here",
    );
    expect(git.getChangesSince).toHaveBeenCalledOnce();
  });
});

it("adds the lines of all files up", () => {
  const file = {
    path: "a",
    patch: "",
    added: 2,
    removed: 1,
    isDeleted: false,
  };
  expect(linesOf([file, file])).toEqual({ added: 4, removed: 2 });
});
