import { describe, expect, it } from "vitest";
import type { BrowserEvent } from "@/shared/api/browser";
import { applyNews } from "../pageNews";
import { changed, page } from "./examples";

const a = page("a");
const b = page("b", { changeId: "c2" });
const failed = {
  is: "failed",
  address: "https://down.example/",
  words: "No answer",
} as const;

describe("what is heard of a page", () => {
  it("changes only that page, and the others stay the same objects", () => {
    const news = changed("a", "https://example.com/next", {
      title: "Next",
      loading: true,
      canGoBack: true,
      canGoForward: true,
    });
    const [next, other] = applyNews([a, b], news);
    expect(next).toEqual({
      ...a,
      address: "https://example.com/next",
      title: "Next",
      loading: true,
      canGoBack: true,
      canGoForward: true,
    });
    expect(other).toBe(b);
  });

  it("says why it did not open, until something arrives", () => {
    const loading = page("a", { loading: true });
    const [broken] = applyNews([loading], {
      type: "failed",
      page: "a",
      address: failed.address,
      words: failed.words,
    });
    expect(broken).toMatchObject({ loading: false, trouble: failed });
    // The address of the page that is still there.
    expect(broken.address).toBe(a.address);

    // That it ended is told after it failed.
    const [still] = applyNews([broken], changed("a", a.address));
    expect(still.trouble).toEqual(failed);
    const [there] = applyNews([still], changed("a", failed.address));
    expect(there.trouble).toBeNull();
  });

  it("does not take WebKit's empty page for one that arrived", () => {
    const fresh = page("a", { address: "", trouble: failed });
    const [next] = applyNews([fresh], changed("a", "about:blank"));
    expect(next.trouble).toEqual(failed);
  });

  it("knows a download, and the page stays where it is", () => {
    const [next] = applyNews([a], {
      type: "cannotShow",
      page: "a",
      address: "https://example.com/plan.zip",
    });
    expect(next).toMatchObject({
      address: a.address,
      trouble: { is: "cannotShow", address: "https://example.com/plan.zip" },
    });
  });

  it("adds a page that another opened, last and for the same change", () => {
    const next = applyNews([b, a], { type: "opened", page: "n", by: "b" });
    expect(next.map(({ id }) => id)).toEqual(["b", "a", "n"]);
    expect(next[2]).toMatchObject({
      changeId: "c2",
      address: "",
      isAwake: true,
      loading: true,
    });
    // Told twice, or by one that is gone.
    expect(applyNews(next, { type: "opened", page: "n", by: "b" })).toBe(next);
    expect(applyNews([a], { type: "opened", page: "n", by: "b" })).toEqual([a]);
  });

  it("takes away one that closed", () => {
    expect(applyNews([a, b], { type: "closed", page: "a" })).toEqual([b]);
  });

  const all: BrowserEvent[] = [
    changed("x", "https://example.com/late"),
    { type: "failed", page: "x", address: "https://x.example/", words: "No" },
    { type: "opened", page: "n", by: "x" },
    { type: "closed", page: "x" },
    { type: "cannotShow", page: "x", address: "https://x.example/" },
    { type: "hasKeyboard", page: "x" },
    { type: "key", page: "x", key: "close" },
  ];
  it.each(all)("$type of a page that is gone changes nothing", (event) => {
    const pages = [a, b];
    expect(applyNews(pages, event)).toBe(pages);
  });

  it.each(
    all.filter(({ type }) => type !== "opened"),
  )("$type of a page that sleeps by now changes nothing", (event) => {
    const pages = [page("x", { isAwake: false })];
    expect(applyNews(pages, event)).toBe(pages);
  });
});
