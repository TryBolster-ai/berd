import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signInFromDesktop } from "../platform/desktopSignIn";

const {
  callHqServer,
  closeExternalBrowser,
  openExternalUrl,
  setStoredAuthToken,
  isTauriRuntime,
  isMobilePlatform,
  isBeingTried,
} = vi.hoisted(() => ({
  callHqServer: vi.fn(),
  closeExternalBrowser: vi.fn(async () => {}),
  openExternalUrl: vi.fn(),
  setStoredAuthToken: vi.fn(),
  isTauriRuntime: vi.fn(() => false),
  isMobilePlatform: vi.fn(() => false),
  isBeingTried: vi.fn(() => false),
}));

vi.mock("../platform/bridge", () => ({
  callHqServer,
  closeExternalBrowser,
  openExternalUrl,
  setStoredAuthToken,
  isTauriRuntime,
  isMobilePlatform,
  isBeingTried,
}));

beforeEach(() => {
  vi.useFakeTimers();
  callHqServer.mockReset();
  closeExternalBrowser.mockReset();
  openExternalUrl.mockReset();
  setStoredAuthToken.mockReset();
  isTauriRuntime.mockReturnValue(false);
  isMobilePlatform.mockReturnValue(false);
  isBeingTried.mockReturnValue(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("signInFromDesktop", () => {
  it("opens the popup synchronously before awaiting the server in preview/browser mode and navigates it once authUrl arrives", async () => {
    const popup = {
      closed: false,
      location: { href: "" },
      close: vi.fn(),
    };
    const openSpy = vi
      .spyOn(window, "open")
      .mockReturnValue(popup as unknown as Window);

    let resolveStart!: (value: { authUrl: string; pollId: string }) => void;
    callHqServer
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStart = resolve;
          }),
      )
      .mockResolvedValueOnce({
        status: "complete",
        token: "tok-1",
        user: { id: "u1", name: "Ada" },
      });

    const controller = new AbortController();
    const pending = signInFromDesktop(controller.signal, "https://hq.test");

    // Must open before the async server request finishes so WebKit keeps the user gesture.
    expect(openSpy).toHaveBeenCalledWith("", "_blank");
    expect(popup.location.href).toBe("");

    resolveStart({
      authUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=abc",
      pollId: "p1",
    });
    await vi.advanceTimersByTimeAsync(1_500);

    await expect(pending).resolves.toEqual({ id: "u1", name: "Ada" });
    expect(popup.location.href).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth?state=abc",
    );
    expect(openExternalUrl).not.toHaveBeenCalled();
    expect(setStoredAuthToken).toHaveBeenCalledWith("tok-1");
  });

  it("closes the pre-opened popup if starting Google sign-in fails", async () => {
    const popup = {
      closed: false,
      location: { href: "" },
      close: vi.fn(),
    };
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    callHqServer.mockRejectedValueOnce(new Error("Server unreachable"));

    const controller = new AbortController();
    await expect(
      signInFromDesktop(controller.signal, "https://hq.test"),
    ).rejects.toThrow("Server unreachable");
    expect(popup.close).toHaveBeenCalledOnce();
  });

  it("uses openExternalUrl directly inside the Tauri desktop app", async () => {
    isTauriRuntime.mockReturnValue(true);
    const openSpy = vi.spyOn(window, "open");
    callHqServer
      .mockResolvedValueOnce({
        authUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=xyz",
        pollId: "p2",
      })
      .mockResolvedValueOnce({
        status: "complete",
        token: "tok-2",
        user: { id: "u2", name: "Cole" },
      });

    const controller = new AbortController();
    const pending = signInFromDesktop(controller.signal, "https://hq.test");
    await vi.advanceTimersByTimeAsync(1_500);

    await expect(pending).resolves.toEqual({ id: "u2", name: "Cole" });
    expect(openSpy).not.toHaveBeenCalled();
    expect(openExternalUrl).toHaveBeenCalledWith(
      "https://accounts.google.com/o/oauth2/v2/auth?state=xyz",
    );
  });
});
