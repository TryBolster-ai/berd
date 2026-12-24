import { describe, expect, it } from "vitest";
import { hasLogo } from "../apps/AppLogo";
import { APP_CATEGORIES, CATALOG } from "../apps/catalog";
import { webAddress } from "../apps/webAddress";
import {
  arrangeSidebar,
  inOrder,
  lastPlace,
  placesAfterMove,
} from "../lib/sidebarLayout";
import type { SidebarItem } from "../types";

const link = (id: string, position: number): SidebarItem => ({
  id,
  kind: "link",
  title: id,
  url: "https://example.test/",
  position,
  hidden: false,
});
const ids = (items: { id: string }[]) => items.map((i) => i.id);

describe("the sidebar's order", () => {
  it("starts with HQ's own, and shows a new mod page by itself", () => {
    expect(
      ids(arrangeSidebar([], [{ key: "m/board", title: "Board" }])),
    ).toEqual([
      "canvas",
      "myday",
      "mod:m/board",
      "products",
      "channels",
      "files",
    ]);
  });

  it("keeps HQ's name for an item until someone gives it another", () => {
    const saved = { ...link("files", 10), kind: "builtin" as const };
    const [first] = arrangeSidebar([{ ...saved, title: "" }], []);
    expect(first).toMatchObject({ id: "files", title: "Files" });
    expect(arrangeSidebar([{ ...saved, title: "Docs" }], [])[0].title).toBe(
      "Docs",
    );
  });

  it("leaves out the page of a mod that is gone", () => {
    const gone = { ...link("mod:x/y", 1), kind: "mod" as const };
    expect(ids(arrangeSidebar([gone], []))).not.toContain("mod:x/y");
  });

  it("puts a new app last, above direct messages", () => {
    const items = arrangeSidebar([], []);
    const next = arrangeSidebar([link("app", lastPlace(items))], []);
    expect(next.at(-1)?.id).toBe("app");
  });
});

describe("moving an item", () => {
  const apply = <T extends { id: string; position?: number | null }>(
    list: T[],
    id: string,
    to: number,
  ) => {
    const places = new Map(
      placesAfterMove(list, id, to).map((p) => [p.id, p.position]),
    );
    return inOrder(
      list.map((i) => ({ ...i, position: places.get(i.id) ?? i.position })),
    );
  };

  it("saves one place, wherever it goes", () => {
    const list = [link("a", 1), link("b", 2), link("c", 3)];
    for (const to of [0, 1, 2]) {
      const others = ids(list).filter((i) => i !== "a");
      expect(placesAfterMove(list, "a", to)).toHaveLength(1);
      expect(ids(apply(list, "a", to))).toEqual([
        ...others.slice(0, to),
        "a",
        ...others.slice(to),
      ]);
    }
  });

  it("gives everything a place when some have none", () => {
    const list = [{ id: "a" }, { id: "b", position: null }, { id: "c" }];
    expect(ids(apply(list, "c", 0))).toEqual(["c", "a", "b"]);
  });

  it("never runs out of room", () => {
    let list = [link("a", 1), link("b", 2), link("c", 3)];
    for (let i = 0; i < 200; i++) {
      const last = list[2].id;
      list = apply(list, last, 1);
      expect(list[1].id).toBe(last);
    }
  });
});

describe("web addresses", () => {
  it.each([
    ["app.example.com", "https://app.example.com/"],
    [" http://example.com/a?b=1 ", "http://example.com/a?b=1"],
    ["localhost:3000/x", "https://localhost:3000/x"],
    ["example.com:8080", "https://example.com:8080/"],
  ])("%s is one", (typed, url) => expect(webAddress(typed)).toBe(url));

  it.each([
    "",
    "hello",
    "javascript:alert(1)",
    "JavaScript:alert(1)//.com",
    " javascript:alert(1).x",
    "data:text/html,<b>.x",
    "file:///etc/passwd",
    "https://user:pass@example.com",
  ])("%s is not", (typed) => expect(webAddress(typed)).toBeNull());
});

describe("the app catalogue", () => {
  it("has usable, unique entries in every tab", () => {
    expect(new Set(CATALOG.map((a) => a.id)).size).toBe(CATALOG.length);
    for (const app of CATALOG) {
      expect(webAddress(app.url), app.id).not.toBeNull();
      expect(app.name && app.tagline, app.id).toBeTruthy();
      expect(hasLogo(app.id), app.id).toBe(true);
    }
    for (const c of APP_CATEGORIES)
      expect(CATALOG.some((a) => a.category === c)).toBe(true);
  });
});
