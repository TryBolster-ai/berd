import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type BrowserEvent,
  clearBrowserData,
  closeBrowserPage,
  connectBrowser,
  focusBrowserPage,
  moveBrowserPage,
  openBrowserPage,
  placeBrowserPage,
  takePicture,
} from "./browser";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage?: (event: unknown) => void;
  },
}));

const place = { x: 1, y: 2, width: 300, height: 400, zoom: 0.5 };

describe("browser API", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(invoke).mockResolvedValue(undefined);
    Object.assign(window, { __TAURI_INTERNALS__: {} });
  });
  afterEach(() => {
    Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  });

  it("gives what the app tells to the listener", async () => {
    vi.mocked(invoke).mockResolvedValue(true);
    const told: BrowserEvent[] = [];

    expect(await connectBrowser((event) => told.push(event))).toBe(true);

    const [command, args] = vi.mocked(invoke).mock.calls[0];
    expect(command).toBe("connect_browser");
    const { events } = args as unknown as {
      events: { onmessage: (event: BrowserEvent) => void };
    };
    events.onmessage({ type: "closed", page: "a" });
    expect(told).toEqual([{ type: "closed", page: "a" }]);
  });

  it("has no pages in an app that is older than the screens", async () => {
    vi.mocked(invoke).mockRejectedValue("Command connect_browser not found");
    expect(await connectBrowser(() => {})).toBe(false);
  });

  it("has no pages outside the desktop app, and asks nobody", async () => {
    Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
    expect(await connectBrowser(() => {})).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does not take any other error for an old app", async () => {
    vi.mocked(invoke).mockRejectedValue("Not from this window");
    await expect(connectBrowser(() => {})).rejects.toBe("Not from this window");
  });

  it("names the arguments as the app reads them", async () => {
    await openBrowserPage("a", { url: "http://localhost:5173" }, { at: place });
    await placeBrowserPage("a", "covered");
    await moveBrowserPage("a", "reload");
    await moveBrowserPage("a", { to: { html: "<p>" } });
    await focusBrowserPage("a");
    await closeBrowserPage("a");
    await clearBrowserData();

    expect(vi.mocked(invoke).mock.calls).toEqual([
      [
        "open_browser_page",
        {
          page: "a",
          target: { url: "http://localhost:5173" },
          spot: { at: place },
        },
      ],
      ["place_browser_page", { page: "a", spot: "covered" }],
      ["move_browser_page", { page: "a", to: "reload" }],
      ["move_browser_page", { page: "a", to: { to: { html: "<p>" } } }],
      ["focus_browser_page", { page: "a" }],
      ["close_browser_page", { page: "a" }],
      ["clear_browser_data"],
    ]);
  });

  it("makes a PNG of a picture's bytes", async () => {
    vi.mocked(invoke).mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);

    const picture = await takePicture({ page: "a" });

    expect(invoke).toHaveBeenCalledWith("take_picture", { of: { page: "a" } });
    expect(picture.type).toBe("image/png");
    expect(picture.size).toBe(3);
  });

  it("asks one page in turn, also after an error, and lets others go ahead", async () => {
    const refuse: Array<(words: string) => void> = [];
    vi.mocked(invoke).mockImplementationOnce(
      () => new Promise((_, reject) => refuse.push(reject)),
    );
    const asked = () => vi.mocked(invoke).mock.calls.map(([name]) => name);

    const opened = openBrowserPage("a", { url: "https://a.test" }, "away");
    const placed = placeBrowserPage("a", "away");
    await closeBrowserPage("b");
    expect(asked()).toEqual(["open_browser_page", "close_browser_page"]);

    refuse[0]("Close a tab first.");
    await expect(opened).rejects.toBe("Close a tab first.");
    await placed;
    expect(asked()[2]).toBe("place_browser_page");
  });

  it("does not let a picture hold up hiding the page", async () => {
    vi.mocked(invoke).mockImplementationOnce(() => new Promise(() => {}));
    void takePicture({ page: "a" });
    await placeBrowserPage("a", "covered");
    expect(invoke).toHaveBeenLastCalledWith("place_browser_page", {
      page: "a",
      spot: "covered",
    });
  });
});
