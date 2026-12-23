import { describe, expect, it } from "vitest";
import { gridLayout, hitsIn, LIST_ROW, listLayout } from "../drive/layout";
import {
  box,
  click,
  everything,
  NOTHING,
  only,
  type Selection,
  standingOn,
  step,
  still,
} from "../drive/selection";

const order = ["a", "b", "c", "d", "e", "f"];
const chosen = (s: Selection) => [...s.ids].sort().join("");

describe("selecting files", () => {
  it("takes one with a click, a range with Shift and one more with Command", () => {
    let now = click(NOTHING, order, "b");
    now = click(now, order, "d", { shift: true });
    expect(chosen(now)).toBe("bcd");
    // The range starts where it did, not where it ended.
    now = click(now, order, "a", { shift: true });
    expect(chosen(now)).toBe("ab");
    now = click(now, order, "f", { toggle: true });
    expect(chosen(now)).toBe("abf");
    expect(chosen(click(now, order, "f", { toggle: true }))).toBe("ab");
  });

  it("moves with the arrows, and grows and shrinks with Shift", () => {
    expect(chosen(step(NOTHING, order, 1, false))).toBe("a");
    expect(chosen(step(NOTHING, order, -1, false))).toBe("f");
    let now = step(only("c"), order, 1, true);
    now = step(now, order, 1, true);
    expect(chosen(now)).toBe("cde");
    expect(chosen(step(now, order, -1, true))).toBe("cd");
    expect(chosen(step(only("e"), order, 3, false))).toBe("f");
  });

  it("goes on from the folder that was left, which is not selected", () => {
    const now = standingOn("c");
    expect(chosen(now)).toBe("");
    expect(chosen(step(now, order, 1, false))).toBe("d");
    expect(chosen(step(now, order, 1, true))).toBe("cd");
  });

  it("adds what a box touches to what was selected before", () => {
    expect(chosen(box(only("a"), ["c", "d"]))).toBe("acd");
    expect(chosen(box(NOTHING, []))).toBe("");
  });

  it("forgets files that others took away, and nothing else", () => {
    const all = everything(order, only("b"));
    expect(still(all, order)).toBe(all);
    const now = still(all, ["a", "c"]);
    expect(chosen(now)).toBe("ac");
    expect(now.active).toBeNull();
  });
});

describe("what a box touches", () => {
  it("counts lines of a list", () => {
    const list = listLayout(600, LIST_ROW);
    const at = (top: number, bottom: number) =>
      hitsIn({ left: 10, right: 20, top, bottom }, list, 4);
    expect(at(LIST_ROW + 1, LIST_ROW * 2 + 1)).toEqual([1, 2]);
    expect(at(0, 9999)).toEqual([0, 1, 2, 3]);
  });

  it("counts tiles and not the space between them", () => {
    const grid = gridLayout(720);
    expect(grid.columns).toBe(4);
    const { tileWidth, rowHeight } = grid;
    expect(
      hitsIn({ left: 5, right: tileWidth + 20, top: 5, bottom: 20 }, grid, 10),
    ).toEqual([0, 1]);
    expect(
      hitsIn(
        { left: tileWidth + 2, right: tileWidth + 8, top: 0, bottom: 50 },
        grid,
        10,
      ),
    ).toEqual([]);
    expect(
      hitsIn(
        { left: 0, right: 5, top: rowHeight + 5, bottom: rowHeight + 9 },
        grid,
        10,
      ),
    ).toEqual([4]);
  });

  it("never shows one tile at a time on a phone", () => {
    expect(gridLayout(300).columns).toBe(2);
  });
});
