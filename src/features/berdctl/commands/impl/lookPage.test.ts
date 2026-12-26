import { beforeEach, describe, expect, it, vi } from "vitest";
import { openPage, closePagesOf } from "@/app/hq/browser/pages";
import { useBrowser } from "@/app/hq/browser/store";
import { closeSide, forgetSide, showTab } from "@/app/hq/side/side";
import { previewPage } from "@/app/hq/side/tabs";
import { useProducts } from "@/features/bolster-hq/products/useProducts";
import { CommandError } from "../types";
import { __resetApprovedLookHostsForTests, lookPageCommand } from "./lookPage";

const mocks = vi.hoisted(() => ({
  pictureOf: vi.fn<() => Promise<Blob>>(),
  saveTempImageAttachment: vi.fn<() => Promise<string>>(),
  connectBrowser: vi.fn(async () => true),
  openBrowserPage: vi.fn(async () => {}),
  placeBrowserPage: vi.fn(async () => {}),
  moveBrowserPage: vi.fn(async () => {}),
  closeBrowserPage: vi.fn(async () => {}),
}));

vi.mock("@/app/hq/browser/takePagePicture", () => ({
  pictureOf: (...args: unknown[]) => mocks.pictureOf(...(args as [])),
}));

vi.mock("@/shared/api/browser", () => ({
  connectBrowser: mocks.connectBrowser,
  openBrowserPage: mocks.openBrowserPage,
  placeBrowserPage: mocks.placeBrowserPage,
  moveBrowserPage: mocks.moveBrowserPage,
  closeBrowserPage: mocks.closeBrowserPage,
  focusBrowserPage: vi.fn(async () => {}),
  takePicture: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
  clearBrowserData: vi.fn(async () => {}),
}));

vi.mock("@/shared/api/system", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api/system")>()),
  saveTempImageAttachment: (...args: unknown[]) =>
    mocks.saveTempImageAttachment(...(args as [])),
}));

describe("berdctl page look", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetApprovedLookHostsForTests();
    closePagesOf("change-1");
    forgetSide("change-1");
    useBrowser.setState({ has: true, pages: [] });
    useProducts.setState({
      place: {
        page: "product",
        productId: "prod-1",
        tab: "code",
        healthTab: "usage",
        codingId: "change-1",
      },
    });
    mocks.pictureOf.mockResolvedValue(
      new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
    );
    mocks.saveTempImageAttachment.mockResolvedValue(
      "/tmp/hq-attachments/page-look.png",
    );
  });

  it("captures the active local Preview tab without prompting the user", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const pid = previewPage("change-1");
    openPage(
      "change-1",
      { url: "http://127.0.0.1:5173/settings?token=abc" },
      pid,
    );
    useBrowser.setState((state) => ({
      pages: state.pages.map((p) =>
        p.id === pid
          ? {
              ...p,
              isAwake: true,
              address: "http://127.0.0.1:5173/settings?token=abc",
              loading: false,
            }
          : p,
      ),
    }));
    showTab("change-1", "preview");

    const result = await lookPageCommand.execute({}, {});

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(result).toEqual({
      change_id: "change-1",
      tab: "preview",
      address: "127.0.0.1:5173/settings",
      loading: false,
      trouble: null,
      screenshot_path: "/tmp/hq-attachments/page-look.png",
    });
    expect(mocks.pictureOf).toHaveBeenCalledWith({ page: pid });
    expect(mocks.saveTempImageAttachment).toHaveBeenCalledOnce();
    confirmSpy.mockRestore();
  });

  it("asks once per external host and refuses when the user declines", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValueOnce(false);
    const pageId = openPage("change-1", {
      url: "https://docs.example.com/secret/reset?code=123",
    });
    useBrowser.setState((state) => ({
      pages: state.pages.map((p) =>
        p.id === pageId
          ? {
              ...p,
              isAwake: true,
              address: "https://docs.example.com/secret/reset?code=123",
              loading: false,
            }
          : p,
      ),
    }));
    showTab("change-1", `page:${pageId}`);

    await expect(lookPageCommand.execute({}, {})).rejects.toMatchObject({
      code: "config_unavailable",
    });
    expect(mocks.pictureOf).not.toHaveBeenCalled();

    confirmSpy.mockReturnValueOnce(true);
    const first = await lookPageCommand.execute({}, {});
    expect(first.address).toBe("docs.example.com");
    expect(first.tab).toBe("page");

    // Approved for this session: second look does not re-prompt.
    const second = await lookPageCommand.execute({}, {});
    expect(second.screenshot_path).toBe("/tmp/hq-attachments/page-look.png");
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    confirmSpy.mockRestore();
  });

  it("refuses cleanly when the coding side panel is closed", async () => {
    closeSide("change-1", "person");
    await expect(lookPageCommand.execute({}, {})).rejects.toBeInstanceOf(
      CommandError,
    );
  });
});
