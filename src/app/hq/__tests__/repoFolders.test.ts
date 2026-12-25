import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  findRepoFolder,
  isRepo,
  pickRepoFolder,
  repoFolderAt,
  repoOfOrigin,
} from "../repoFolders";

const { git, system, open } = vi.hoisted(() => ({
  git: { getGitState: vi.fn(), getOriginUrl: vi.fn() },
  system: { getHomeDir: vi.fn(), pathExists: vi.fn() },
  open: vi.fn(),
}));
vi.mock("@/shared/api/git", () => git);
vi.mock("@/shared/api/system", () => system);
vi.mock("@tauri-apps/plugin-dialog", () => ({ open }));

/** What is on this computer: folders with the address each came from. */
function computer(folders: Record<string, string | null>) {
  system.getHomeDir.mockResolvedValue("/Users/ada");
  system.pathExists.mockImplementation(async (path: string) => path in folders);
  git.getGitState.mockImplementation(async (path: string) => ({
    isGitRepo: folders[path] !== null,
    mainWorktreePath: path,
  }));
  git.getOriginUrl.mockImplementation(async (path: string) => folders[path]);
}

beforeEach(() => vi.clearAllMocks());

describe("the address of a repo", () => {
  it.each([
    "https://github.com/harbour/app.git",
    "https://github.com/harbour/app",
    "https://github.com/harbour/app/",
    "https://somebody@github.com/harbour/app.git",
    "http://www.github.com/harbour/app",
    "git@github.com:harbour/app.git",
    "git@github.com:harbour/app",
    "github.com:harbour/app.git",
    "ssh://git@github.com/harbour/app.git",
    "ssh://git@ssh.github.com:443/harbour/app.git",
    "git@github.com-work:harbour/app.git",
    "git@GitHub.com:Harbour/App.git",
  ])("is the same one as %s", (origin) => {
    expect(isRepo(origin, "harbour/app")).toBe(true);
  });

  it.each([
    "https://github.com/harbour/other.git",
    "https://github.com/someone/app.git",
    "https://gitlab.com/harbour/app.git",
    "https://github.com.evil.example/harbour/app.git",
    "https://evil.example/github.com/harbour/app",
    "git@gitlab.com:harbour/app.git",
    "/Users/ada/repos/harbour/app",
    "",
    null,
  ])("is another one than %s", (origin) => {
    expect(isRepo(origin, "harbour/app")).toBe(false);
  });

  it("keeps the dots in a name", () => {
    expect(repoOfOrigin("git@github.com:harbour/app.web.git")).toBe(
      "harbour/app.web",
    );
  });
});

describe("the copy a folder belongs to", () => {
  it("is found from a folder inside it", async () => {
    computer({ "/repos/app/src": "git@github.com:harbour/app.git" });
    git.getGitState.mockResolvedValue({
      isGitRepo: true,
      mainWorktreePath: "/repos/app",
    });
    expect(await repoFolderAt("/repos/app/src", "harbour/app")).toBe(
      "/repos/app",
    );
  });

  it("says which repo it is when it is another one", async () => {
    computer({ "/repos/web": "https://github.com/harbour/web" });
    await expect(repoFolderAt("/repos/web", "harbour/app")).rejects.toThrow(
      "This folder belongs to harbour/web and not to harbour/app",
    );
  });

  it("says so when it is no copy at all", async () => {
    computer({ "/pictures": null });
    await expect(repoFolderAt("/pictures", "harbour/app")).rejects.toThrow(
      "This folder holds no copy of harbour/app",
    );
  });

  it("asks again after the wrong one was picked, and takes no for an answer", async () => {
    computer({ "/repos/web": "https://github.com/harbour/web" });
    open.mockResolvedValueOnce("/repos/web").mockResolvedValueOnce(null);
    await expect(pickRepoFolder("harbour/app")).rejects.toThrow("Pick another");
    expect(await pickRepoFolder("harbour/app")).toBeNull();
  });
});

describe("looking for a copy", () => {
  it("suggests the one that is there and matches", async () => {
    computer({
      "/Users/ada/repos/app": "https://github.com/someone/app.git",
      "/Users/ada/code/app": "git@github.com:harbour/app.git",
    });
    expect(await findRepoFolder("harbour/app")).toBe("/Users/ada/code/app");
  });

  it("suggests nothing when only the name fits", async () => {
    computer({ "/Users/ada/repos/app": null });
    expect(await findRepoFolder("harbour/app")).toBeNull();
  });

  it("does not look where macOS would ask the person first", async () => {
    computer({});
    await findRepoFolder("harbour/app");
    for (const [path] of system.pathExists.mock.calls)
      expect(path).not.toMatch(/Documents|Desktop|Downloads/);
  });
});
