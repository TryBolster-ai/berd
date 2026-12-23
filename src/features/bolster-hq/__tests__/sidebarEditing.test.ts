import { describe, expect, it } from "vitest";
import { arrangeSidebar, withSidebarChanges } from "../lib/sidebarLayout";
import { pickShared } from "../sync/changes";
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

  it("opens a workspace saved before the sidebar could be changed", () => {
    const old = createSeedWorkspace() as Partial<
      ReturnType<typeof createSeedWorkspace>
    >;
    old.sidebarItems = undefined;
    expect(pickShared(old as never).sidebarItems).toEqual([]);
  });
});
