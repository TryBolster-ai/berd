import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getChangesLike,
  getChangesSince,
  getOriginUrl,
  repairWorktree,
  sendBranch,
} from "@/shared/api/git";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("git API for work of HQ", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks where the folder's repository is", async () => {
    vi.mocked(invoke).mockResolvedValue("git@github.com:owner/name.git");
    expect(await getOriginUrl("/work")).toBe("git@github.com:owner/name.git");
    expect(invoke).toHaveBeenCalledWith("get_git_origin_url", {
      path: "/work",
    });
  });

  it("asks what changed since the work started", async () => {
    const files = [
      {
        path: "a.ts",
        added: 1,
        removed: 0,
        isDeleted: false,
        patch: "@@ +1 @@",
      },
    ];
    vi.mocked(invoke).mockResolvedValue(files);
    expect(await getChangesSince("/work", "origin/main")).toEqual(files);
    expect(invoke).toHaveBeenCalledWith("get_git_changes_since", {
      path: "/work",
      base: "origin/main",
    });
  });

  it("asks for files by a rule that Rust reads the same way", async () => {
    vi.mocked(invoke).mockResolvedValue([]);
    await getChangesLike("/work", "origin/main", /(^|\/)\.envrc$/i);
    expect(invoke).toHaveBeenCalledWith("get_git_changes_like", {
      path: "/work",
      base: "origin/main",
      like: "(?i)(^|\\/)\\.envrc$",
    });
    await getChangesLike("/work", "origin/main", /a$/);
    expect(invoke).toHaveBeenLastCalledWith(
      "get_git_changes_like",
      expect.objectContaining({ like: "a$" }),
    );
  });

  it("sends a branch and says which commit it ends with", async () => {
    vi.mocked(invoke).mockResolvedValue({ sha: "abc" });
    expect(
      await sendBranch("/work", "hq/a/b", "origin/main", "What changed"),
    ).toEqual({ sha: "abc" });
    expect(invoke).toHaveBeenCalledWith("git_send_branch", {
      path: "/work",
      branch: "hq/a/b",
      base: "origin/main",
      message: "What changed",
    });
  });

  it("finds a work folder again from where the repo was moved to", async () => {
    vi.mocked(invoke).mockResolvedValue(null);
    await repairWorktree("/moved/app", "/app-worktrees/x");
    expect(invoke).toHaveBeenCalledWith("git_repair_worktree", {
      path: "/moved/app",
      worktreePath: "/app-worktrees/x",
    });
  });
});
