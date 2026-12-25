import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type LinkHost, LinkHostProvider } from "@/shared/ui/LinkHost";
import { trustDomain } from "@/shared/lib/trustedDomains";
import { MessageResponse } from "./message";

function hostThatSays(isShown: boolean) {
  return {
    openPage: vi.fn(() => isShown),
    openFile: vi.fn(() => isShown),
  } satisfies LinkHost;
}

const says = (markdown: string, host: LinkHost | null) => (
  <LinkHostProvider host={host}>
    <MessageResponse mode="static">{markdown}</MessageResponse>
  </LinkHostProvider>
);

const codeWith = (text: string) => {
  const code = screen.getByText(text);
  expect(code).toHaveAttribute("data-streamdown", "inline-code");
  return code;
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(openUrl).mockReset().mockResolvedValue(undefined);
});

describe("a link that the agent wrote", () => {
  const LINK = "[the docs](https://example.com/docs 'Your bank')";
  const link = () => screen.getByRole("link", { name: "the docs" });

  it("opens with the host, without the question, and shows its whole address", () => {
    const host = hostThatSays(true);
    render(says(LINK, host));
    expect(link()).toHaveAttribute("title", "https://example.com/docs");

    fireEvent.click(link());
    expect(host.openPage).toHaveBeenCalledExactlyOnceWith(
      "https://example.com/docs",
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens in the own browser with Cmd, without the question", async () => {
    const host = hostThatSays(true);
    render(says(LINK, host));

    fireEvent.click(link(), { metaKey: true });
    await waitFor(() =>
      expect(openUrl).toHaveBeenCalledExactlyOnceWith(
        "https://example.com/docs",
      ),
    );
    expect(host.openPage).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["a host that says no", () => hostThatSays(false)],
    ["no host", () => null],
  ])("asks about an unknown site with %s", (_, host) => {
    render(says(LINK, host()));
    fireEvent.click(link());

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("opens a trusted site in the browser when the host says no", async () => {
    trustDomain("example.com");
    render(says(LINK, hostThatSays(false)));
    fireEvent.click(link());

    await waitFor(() => expect(openUrl).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks without a host also with Cmd, and keeps the agent's title", () => {
    render(says(LINK, null));
    expect(link()).toHaveAttribute("title", "Your bank");
    fireEvent.click(link(), { metaKey: true });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("does not take mail to the host", () => {
    const host = hostThatSays(true);
    render(says("[write](mailto:a@example.com)", host));
    fireEvent.click(screen.getByRole("link", { name: "write" }));

    expect(host.openPage).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("an address in backticks", () => {
  it.each([
    ["http://localhost:5173/a", "http://localhost:5173/a"],
    ["localhost:5173", "http://localhost:5173/"],
  ])("%s can be pressed and looks like code", (text, address) => {
    const host = hostThatSays(true);
    render(says(`It runs at \`${text}\` now.`, host));

    const link = codeWith(text).closest("a");
    expect(link).toHaveAttribute("href", address);
    expect(link).toHaveAttribute("title", address);
    fireEvent.click(codeWith(text));
    expect(host.openPage).toHaveBeenCalledExactlyOnceWith(address);
  });

  it("asks when the host says no", () => {
    render(says("`https://example.com/a`", hostThatSays(false)));
    fireEvent.click(codeWith("https://example.com/a"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("stays plain code with words around it", () => {
    render(says("Run `curl http://localhost:5173` first", hostThatSays(true)));
    expect(codeWith("curl http://localhost:5173").closest("a")).toBeNull();
  });

  it("stays plain code without a host", () => {
    render(says("It runs at `http://localhost:5173` now.", null));
    expect(codeWith("http://localhost:5173").closest("a")).toBeNull();
  });

  it("follows a host that comes and goes", () => {
    const { rerender } = render(says("At `localhost:5173`", null));
    expect(codeWith("localhost:5173").closest("a")).toBeNull();
    rerender(says("At `localhost:5173`", hostThatSays(true)));
    expect(codeWith("localhost:5173").closest("a")).not.toBeNull();
    rerender(says("At `localhost:5173`", null));
    expect(codeWith("localhost:5173").closest("a")).toBeNull();
  });

  it("is one link when it already is one, and leads where that leads", () => {
    const host = hostThatSays(true);
    render(says("[`localhost:5173`](https://example.com/)", host));

    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.click(codeWith("localhost:5173"));
    expect(host.openPage).toHaveBeenCalledExactlyOnceWith(
      "https://example.com/",
    );
  });

  it("stays code in a block of code", () => {
    render(says("```\nhttp://localhost:5173\n```", hostThatSays(true)));
    expect(screen.queryByRole("link")).toBeNull();
  });
});
