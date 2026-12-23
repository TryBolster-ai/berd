import { describe, expect, it } from "vitest";
import { arrangeSidebar, withSidebarChanges } from "../lib/sidebarLayout";
import { pickShared, withChange } from "../sync/changes";
import { createSeedWorkspace } from "../seedData";

describe("editing the sidebar", () => {
  it("keeps following a mod page's name until someone renames it", () => {
    const [page] = arrangeSidebar([], [{ key: "m/a", title: "Bugs" }]).filter(
      (i) => i.kind === "mod",
    );
    const moved = withSidebarChanges(
      [],
      [{ item: page, patch: { position: 1 } }],
    );
    const title = (stored: typeof moved, name: string) =>
      arrangeSidebar(stored, [{ key: "m/a", title: name }]).find(
        (i) => i.id === page.id,
      )?.title;
    expect(title(moved, "All bugs")).toBe("All bugs");
    const renamed = withSidebarChanges(moved, [
      { item: page, patch: { title: "Mine" } },
    ]);
    expect(renamed).toHaveLength(1);
    expect(title(renamed, "All bugs")).toBe("Mine");
  });

  it("saves only what was changed about an item HQ shows by itself", () => {
    const files = arrangeSidebar([], []).find((i) => i.id === "files");
    if (!files) throw new Error("no files");
    const renamed = withSidebarChanges(
      [],
      [{ item: files, patch: { title: "Docs" } }],
    );
    expect(renamed).toEqual([{ id: "files", kind: "builtin", title: "Docs" }]);
    expect(arrangeSidebar(renamed, []).find((i) => i.id === "files")).toEqual({
      ...files,
      title: "Docs",
    });
  });

  it("keeps what a colleague changed about the same item first", () => {
    const theirs = pickShared({
      ...createSeedWorkspace(),
      sidebarItems: [
        { id: "files", kind: "builtin", title: "", position: 9, hidden: true },
      ],
    } as never);
    const both = withChange(theirs, {
      collection: "sidebarItems",
      key: "files",
      op: "create",
      value: { id: "files", kind: "builtin", title: "Docs" },
    });
    expect(both.sidebarItems).toEqual([
      {
        id: "files",
        kind: "builtin",
        title: "Docs",
        position: 9,
        hidden: true,
      },
    ]);
  });

  it("opens a workspace saved before the sidebar could be changed", () => {
    const old = createSeedWorkspace() as Partial<
      ReturnType<typeof createSeedWorkspace>
    >;
    old.sidebarItems = undefined;
    expect(pickShared(old as never).sidebarItems).toEqual([]);
  });
});
