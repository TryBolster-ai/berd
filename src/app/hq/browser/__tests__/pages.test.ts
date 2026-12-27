import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { connectBrowser, openBrowserPage } from "@/shared/api/browser";
import * as pages from "../pages";
import { useBrowser } from "../store";
import { changed } from "./examples";
import * as app from "./fakeBrowser";

vi.mock("@/shared/api/browser", () => import("./fakeBrowser"));
vi.mock("@/features/bolster-hq/platform/bridge", () => ({
  openExternalUrl: vi.fn(),
}));

const { openPage, movePage, closePage, closePagesOf, onPageWish } = pages;
const get = (id: string) =>
  useBrowser.getState().pages.find((page) => page.id === id);
const settle = () => act(async () => {});
const url = (address: string) => ({ url: address });

beforeEach(() => {
  vi.clearAllMocks();
  app.asked.length = 0;
});
afterEach(async () => {
  for (const { changeId } of useBrowser.getState().pages)
    closePagesOf(changeId);
  await settle();
});

/** One that is open and has arrived. */
async function opened(address: string, changeId = "c1") {
  const id = openPage(changeId, url(address));
  await settle();
  app.tell(changed(id, address, { title: address }));
  return id;
}

describe("opening", () => {
  it("opens it in the app, out of sight, and knows no address before it arrived", async () => {
    const id = openPage("c1", url("https://example.com/"));
    expect(get(id)).toMatchObject({ address: "", loading: true });
    await settle();
    expect(app.asked).toEqual([
      ["open", id, url("https://example.com/"), "away"],
    ]);
    app.tell(changed(id, "https://example.com/", { title: "Example" }));
    expect(get(id)).toMatchObject({
      address: "https://example.com/",
      loading: false,
    });
  });

  it("gives one that is open already the new target", async () => {
    openPage("c1", url("http://127.0.0.1:1540/"), "preview:c1");
    openPage("c1", url("http://127.0.0.1:1541/"), "preview:c1");
    await settle();
    expect(app.asked.at(-1)).toEqual([
      "move",
      "preview:c1",
      { to: url("http://127.0.0.1:1541/") },
    ]);
    const { result } = renderHook(() => pages.usePages("c1"));
    expect(result.current).toHaveLength(1);
  });

  it("asks the app nothing for an empty one, until there is an address", async () => {
    const id = openPage("c1", url("about:blank"));
    await settle();
    expect(app.asked).toEqual([]);
    expect(useBrowser.getState().wantsAddress).toBe(id);
    movePage(id, { to: url("https://example.com/") });
    await settle();
    expect(app.asked).toEqual([
      ["open", id, url("https://example.com/"), "away"],
    ]);
  });

  it("lists the pages of a change in the order they were opened", async () => {
    const first = await opened("https://a.example/");
    await opened("https://b.example/", "c2");
    const second = await opened("https://c.example/");
    const { result } = renderHook(() => pages.usePages("c1"));
    expect(result.current.map(({ id }) => id)).toEqual([first, second]);
    act(() => closePagesOf("c1"));
    expect(result.current).toEqual([]);
    expect(useBrowser.getState().pages).toHaveLength(1);
  });

  it("says in the page why the app refused, and can try again", async () => {
    app.openBrowserPage.mockRejectedValueOnce("Close a tab first.");
    const id = openPage("c1", url("https://example.com/"));
    await settle();
    expect(get(id)).toMatchObject({
      loading: false,
      trouble: {
        is: "failed",
        address: "https://example.com/",
        words: "Close a tab first.",
      },
    });
    movePage(id, "reload");
    await settle();
    expect(app.openBrowserPage).toHaveBeenCalledTimes(2);
    expect(get(id)?.trouble).toBeNull();
  });
});

describe("a page that did not open", () => {
  const down = "https://down.example/";
  async function failed() {
    const id = await opened("https://example.com/");
    app.tell({ type: "failed", page: id, address: down, words: "No answer" });
    app.asked.length = 0;
    return id;
  }

  it("is tried again itself, and not the page before it", async () => {
    const id = await failed();
    movePage(id, "reload");
    await settle();
    expect(app.asked).toEqual([["move", id, { to: url(down) }]]);
  });

  it("goes back to the page that is still there", async () => {
    const id = await failed();
    movePage(id, "back");
    await settle();
    expect(get(id)).toMatchObject({
      trouble: null,
      address: "https://example.com/",
    });
    expect(app.asked).toEqual([]);
  });

  it("loads a text of HTML again, which has no address", async () => {
    const id = openPage("c1", { html: "<p>Plan</p>" });
    app.tell({ type: "failed", page: id, address: "", words: "It crashed" });
    movePage(id, "reload");
    await settle();
    expect(app.asked.at(-1)).toEqual([
      "move",
      id,
      { to: { html: "<p>Plan</p>" } },
    ]);
  });
});

describe("six pages stay awake", () => {
  it("closes the one shown longest ago in the app and loads its address when it is shown", async () => {
    const first = await opened("https://1.example/");
    app.tell(changed(first, "https://1.example/deep", { canGoBack: true }));
    for (const n of [2, 3, 4, 5, 6])
      await opened(`https://${n}.example/`, `c${n}`);
    expect(get(first)?.isAwake).toBe(true);
    const seventh = await opened("https://7.example/");
    expect(get(first)).toMatchObject({
      isAwake: false,
      address: "https://1.example/deep",
      canGoBack: false,
    });
    expect(app.asked).toContainEqual(["close", first]);
    expect(get(seventh)?.isAwake).toBe(true);

    app.asked.length = 0;
    pages.wake(first);
    await settle();
    expect(app.asked).toContainEqual([
      "open",
      first,
      url("https://1.example/deep"),
      "away",
    ]);
    const awake = useBrowser.getState().pages.filter((p) => p.isAwake);
    expect(awake).toHaveLength(6);
  });
});

describe("wishes from a page", () => {
  it("tells of a page that another opened, once it is in the list", async () => {
    const by = await opened("https://example.com/");
    const heard = vi.fn();
    const stop = onPageWish(({ is, page }) =>
      heard(is, page.id, get(page.id)?.changeId),
    );
    app.tell({ type: "opened", page: "popup", by });
    expect(heard).toHaveBeenCalledExactlyOnceWith("opened", "popup", "c1");
    stop();
    app.tell({ type: "key", page: by, key: "close" });
    expect(heard).toHaveBeenCalledOnce();
  });

  it("closes one that nobody can see, because its opener is gone", async () => {
    const by = await opened("https://example.com/");
    closePage(by);
    const heard = vi.fn();
    const stop = onPageWish(heard);
    app.tell({ type: "opened", page: "popup", by });
    await settle();
    expect(app.asked).toContainEqual(["close", "popup"]);
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  it("passes HQ's keys on, but not of a page that is closed already", async () => {
    const id = await opened("https://example.com/");
    const heard = vi.fn();
    const stop = onPageWish(({ is, page }) => heard(is, page.id));
    app.tell({ type: "key", page: id, key: "close" });
    closePage(id);
    app.tell({ type: "key", page: id, key: "close" });
    expect(heard).toHaveBeenCalledExactlyOnceWith("close", id);
    stop();
  });

  it("hands Google sign-in popups from Preview straight to the real browser", async () => {
    openPage("c1", url("http://127.0.0.1:1540/"), "preview:c1");
    await settle();
    app.tell({ type: "opened", page: "google-popup", by: "preview:c1" });
    expect(get("google-popup")).toMatchObject({ openedBy: "preview:c1" });

    const authUrl = "https://accounts.google.com/o/oauth2/v2/auth?state=abc";
    app.tell(
      changed(
        "google-popup",
        `http://127.0.0.1:1540/?hq_open_external=${encodeURIComponent(authUrl)}`,
      ),
    );
    await settle();

    expect(openExternalUrl).toHaveBeenCalledExactlyOnceWith(authUrl);
    expect(get("google-popup")).toBeUndefined();
    expect(app.asked).toContainEqual(["close", "google-popup"]);
  });

  it("keeps non-Google popups from Preview in the panel", async () => {
    openPage("c1", url("http://127.0.0.1:1540/"), "preview:c1");
    await settle();
    app.tell({ type: "opened", page: "docs-popup", by: "preview:c1" });
    app.tell(changed("docs-popup", "https://example.com/docs"));
    await settle();

    expect(openExternalUrl).not.toHaveBeenCalled();
    expect(get("docs-popup")).toMatchObject({
      address: "https://example.com/docs",
    });
  });
});

describe("whether this app can show pages", () => {
  afterEach(() => {
    vi.mocked(connectBrowser).mockReset();
  });
  /** HQ as it is after it was started anew. */
  async function fresh(connect: () => Promise<boolean>) {
    vi.resetModules();
    vi.mocked(connectBrowser).mockImplementation(connect);
    return import("../pages");
  }

  it("is not known at first, and is asked once", async () => {
    const { useHasBrowser } = await fresh(async () => true);
    const { result } = renderHook(() => useHasBrowser());
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(true));
    renderHook(() => useHasBrowser());
    // A second time would close every page.
    expect(connectBrowser).toHaveBeenCalledOnce();
  });

  it("is no where the app cannot, and a page says so", async () => {
    const { useHasBrowser, ...desk } = await fresh(async () => false);
    const { result } = renderHook(() => useHasBrowser());
    await waitFor(() => expect(result.current).toBe(false));
    const id = desk.openPage("c1", url("https://example.com/"));
    const page = renderHook(() => desk.usePage(id));
    await waitFor(() =>
      expect(page.result.current?.trouble).toMatchObject({
        words: "HQ cannot show pages on this computer",
      }),
    );
    expect(openBrowserPage).not.toHaveBeenCalled();
  });

  it("is asked again after the asking itself went wrong", async () => {
    let isBroken = true;
    const { useHasBrowser } = await fresh(async () => {
      if (isBroken) throw "The app did not answer";
      return true;
    });
    const { result } = renderHook(() => useHasBrowser());
    await settle();
    expect(result.current).toBe(false);
    isBroken = false;
    renderHook(() => useHasBrowser());
    await waitFor(() => expect(result.current).toBe(true));
  });
});
