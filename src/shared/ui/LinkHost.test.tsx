import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type LinkHost, LinkHostProvider, useLinkPress } from "./LinkHost";
import { LinkifiedText } from "./LinkifiedText";

const PAGE = "https://example.com/a";

function hostThatSays(isShown: boolean) {
  return {
    openPage: vi.fn(() => isShown),
    openFile: vi.fn(() => isShown),
  } satisfies LinkHost;
}

function showLink(host: LinkHost | null) {
  render(
    <LinkHostProvider host={host}>
      <LinkifiedText text={`Look at ${PAGE} please`} />
    </LinkHostProvider>,
  );
  return screen.getByRole("link", { name: PAGE });
}

beforeEach(() => {
  vi.mocked(openUrl).mockReset().mockResolvedValue(undefined);
});

describe("a link that a person wrote", () => {
  it("opens with the host, and not in the browser", async () => {
    const host = hostThatSays(true);
    fireEvent.click(showLink(host));

    expect(host.openPage).toHaveBeenCalledExactlyOnceWith(PAGE);
    await Promise.resolve();
    expect(openUrl).not.toHaveBeenCalled();
  });

  it.each([
    { metaKey: true },
    { ctrlKey: true },
  ])("opens in the own browser with %o", async (keys) => {
    const host = hostThatSays(true);
    fireEvent.click(showLink(host), keys);

    await waitFor(() => expect(openUrl).toHaveBeenCalledExactlyOnceWith(PAGE));
    expect(host.openPage).not.toHaveBeenCalled();
  });

  it("opens in the browser when the host says no", async () => {
    fireEvent.click(showLink(hostThatSays(false)));
    await waitFor(() => expect(openUrl).toHaveBeenCalledExactlyOnceWith(PAGE));
  });

  it("opens in the browser without a host", async () => {
    fireEvent.click(showLink(null));
    await waitFor(() => expect(openUrl).toHaveBeenCalledExactlyOnceWith(PAGE));
  });

  it("takes a middle click for a press, and leaves a right click alone", () => {
    const host = hostThatSays(true);
    const link = showLink(host);

    fireEvent(link, new MouseEvent("auxclick", { button: 2, bubbles: true }));
    expect(host.openPage).not.toHaveBeenCalled();

    const middle = new MouseEvent("auxclick", {
      button: 1,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(link, middle);
    expect(host.openPage).toHaveBeenCalledExactlyOnceWith(PAGE);
    expect(middle.defaultPrevented).toBe(true);
  });

  it("has nothing added to it without a host", () => {
    const link = showLink(null);
    const middle = new MouseEvent("auxclick", {
      button: 1,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(link, middle);

    expect(link).not.toHaveAttribute("title");
    expect(middle.defaultPrevented).toBe(false);
  });
});

describe("useLinkPress", () => {
  function press(host: LinkHost | null, address: string) {
    let answer: boolean | undefined;
    function Pressing() {
      const pressLink = useLinkPress();
      answer = pressLink(address, { metaKey: true, ctrlKey: false });
      return null;
    }
    render(
      <LinkHostProvider host={host}>
        <Pressing />
      </LinkHostProvider>,
    );
    return answer;
  }

  it.each([
    "mailto:a@example.com",
    "tel:123",
    "berd://session/1",
  ])("leaves %s to the place it stands in", (address) => {
    expect(press(hostThatSays(true), address)).toBe(false);
  });

  it("does nothing with Cmd without a host, as it always was", () => {
    expect(press(null, PAGE)).toBe(false);
    expect(openUrl).not.toHaveBeenCalled();
  });
});
