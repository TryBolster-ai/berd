import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trustDomain } from "@/shared/lib/trustedDomains";
import type { Message } from "@/shared/types/messages";
import { type LinkHost, LinkHostProvider } from "@/shared/ui/LinkHost";
import { MessageBubble } from "../MessageBubble";
import { useMcpAppOpenLink } from "../useMcpAppOpenLink";

const PAGE = "https://example.com/report";

function hostThatSays(isShown: boolean) {
  return {
    openPage: vi.fn(() => isShown),
    openFile: vi.fn(() => isShown),
  } satisfies LinkHost;
}

const inside =
  (host: LinkHost | null) =>
  ({ children }: { children: ReactNode }) => (
    <LinkHostProvider host={host}>{children}</LinkHostProvider>
  );

beforeEach(() => {
  localStorage.clear();
  vi.mocked(openUrl).mockReset().mockResolvedValue(undefined);
});

describe("an address that somebody attached", () => {
  const message: Message = {
    id: "u1",
    role: "user",
    created: 1,
    content: [{ type: "text", text: "See attached" }],
    metadata: { attachments: [{ type: "url", name: "report", url: PAGE }] },
  };
  const press = (host: LinkHost | null, keys = {}) => {
    render(<MessageBubble message={message} />, { wrapper: inside(host) });
    fireEvent.click(
      screen.getByRole("button", { name: /open attachment report/i }),
      keys,
    );
  };

  it("opens with the host", () => {
    const host = hostThatSays(true);
    press(host);
    expect(host.openPage).toHaveBeenCalledExactlyOnceWith(PAGE);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("opens in the own browser with Cmd", async () => {
    const host = hostThatSays(true);
    press(host, { metaKey: true });
    await waitFor(() => expect(openUrl).toHaveBeenCalledExactlyOnceWith(PAGE));
    expect(host.openPage).not.toHaveBeenCalled();
  });

  it.each([
    ["when the host says no", () => hostThatSays(false)],
    ["without a host", () => null],
  ])("opens in the browser %s", (_, host) => {
    press(host());
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(PAGE);
  });
});

describe("a link from a tool's own small app", () => {
  const asking = (host: LinkHost | null) =>
    renderHook(() => useMcpAppOpenLink(), { wrapper: inside(host) }).result;

  it("is asked about first, then the host shows it", async () => {
    const host = hostThatSays(true);
    const app = asking(host);
    let answer: Promise<unknown> | undefined;
    act(() => {
      answer = app.current.handleOpenLink({ url: PAGE });
    });
    expect(app.current.pendingOpenLinkUrl).toBe(PAGE);
    expect(host.openPage).not.toHaveBeenCalled();

    await act(() => app.current.handleConfirmOpenLink(PAGE));
    expect(host.openPage).toHaveBeenCalledExactlyOnceWith(PAGE);
    expect(openUrl).not.toHaveBeenCalled();
    await expect(answer).resolves.toEqual({});
  });

  it("goes nowhere when the person says no", async () => {
    const host = hostThatSays(true);
    const app = asking(host);
    let answer: Promise<unknown> | undefined;
    act(() => {
      answer = app.current.handleOpenLink({ url: PAGE });
    });
    act(() => app.current.handleOpenLinkModalClose());

    await expect(answer).resolves.toEqual({ isError: true });
    expect(host.openPage).not.toHaveBeenCalled();
  });

  it.each([
    ["when the host says no", () => hostThatSays(false)],
    ["without a host", () => null],
  ])("opens in the browser after the yes %s", async (_, host) => {
    const app = asking(host());
    act(() => {
      void app.current.handleOpenLink({ url: PAGE });
    });
    await act(() => app.current.handleConfirmOpenLink(PAGE));
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(PAGE);
  });

  it("is shown at once for a site the person trusts", async () => {
    trustDomain("example.com");
    const host = hostThatSays(true);
    const app = asking(host);
    await expect(app.current.handleOpenLink({ url: PAGE })).resolves.toEqual(
      {},
    );
    expect(host.openPage).toHaveBeenCalledExactlyOnceWith(PAGE);
    expect(openUrl).not.toHaveBeenCalled();
  });
});
