import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DropdownMenuItem } from "@/shared/ui/dropdown-menu";
import { BrowserBar } from "../BrowserBar";
import { closePagesOf, openPage } from "../pages";
import { changed } from "./examples";
import * as app from "./fakeBrowser";

vi.mock("@/shared/api/browser", () => import("./fakeBrowser"));

const { openExternalUrl } = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));
vi.mock("@/features/bolster-hq/platform/bridge", async (original) => ({
  ...(await original<object>()),
  openExternalUrl,
}));

const address = "https://example.com/plans";
const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Address" });
const button = (name: string) => screen.getByRole("button", { name });
const hear = (event: Parameters<typeof app.tell>[0]) =>
  act(async () => app.tell(event));

beforeEach(() => {
  vi.clearAllMocks();
  app.asked.length = 0;
});
afterEach(() => act(async () => closePagesOf("c1")));

async function bar(more: Partial<Parameters<typeof BrowserBar>[0]> = {}) {
  const id = openPage("c1", { url: address });
  render(<BrowserBar id={id} {...more} />);
  await hear(changed(id, address, { canGoBack: true }));
  app.asked.length = 0;
  return id;
}

describe("the buttons", () => {
  it("go back, forward, and load again or stop", async () => {
    const id = await bar();
    expect(button("Forward")).toBeDisabled();
    await userEvent.click(button("Back"));
    await userEvent.click(button("Reload"));
    await hear(changed(id, address, { canGoForward: true, loading: true }));
    expect(button("Back")).toBeDisabled();
    await userEvent.click(button("Forward"));
    await userEvent.click(button("Stop loading"));
    expect(app.asked).toEqual([
      ["move", id, "back"],
      ["move", id, "reload"],
      ["move", id, "forward"],
      ["move", id, "stop"],
    ]);
  });

  it("switch to a computer's width and back", async () => {
    await bar();
    const wide = button("Computer width");
    expect(wide).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(wide);
    expect(wide).toHaveAttribute("aria-pressed", "true");
  });

  it("open where the page is in the person's own browser", async () => {
    await bar();
    await userEvent.click(button("Open in my browser"));
    expect(openExternalUrl).toHaveBeenCalledWith(address);
  });

  it("have room for more, in the menu and at the end", async () => {
    await bar({
      menu: <DropdownMenuItem>Open links here</DropdownMenuItem>,
      children: <button type="button">Output</button>,
    });
    expect(button("Output")).toBeInTheDocument();
    await userEvent.click(button("More"));
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Open links here", "Clear browsing data"]);
  });

  it("clear what websites stored only after asking", async () => {
    await bar();
    await userEvent.click(button("More"));
    await userEvent.click(screen.getByText("Clear browsing data"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("forget your sign-ins");
    expect(app.asked).toEqual([]);

    app.clearBrowserData.mockRejectedValueOnce("The store is in use");
    await userEvent.click(button("Clear it"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await userEvent.click(button("Clear it"));
    expect(app.asked).toEqual([["clear"]]);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Not nowhere, for whoever goes on with the keys.
    expect(button("More")).toHaveFocus();
  });
});

describe("the address field", () => {
  it("goes to what was typed, and the page gets the keyboard once it is there", async () => {
    const id = await bar();
    await userEvent.click(field());
    // The whole of it, and marked, so that typing replaces it.
    expect(field()).toHaveValue(address);
    expect(field().selectionStart).toBe(0);
    expect(field().selectionEnd).toBe(address.length);
    await userEvent.keyboard("localhost:5173{Enter}");
    expect(app.asked).toEqual([
      ["move", id, { to: { url: "http://localhost:5173/" } }],
    ]);
  });

  it("says when it is no address, and asks nobody", async () => {
    await bar();
    await userEvent.click(field());
    await userEvent.keyboard("how to tie a bowline{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That is not an address",
    );
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription(/That is not an address/);
    expect(field()).toHaveValue("how to tie a bowline");
    expect(app.asked).toEqual([]);
    await userEvent.keyboard("x");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(field()).toHaveValue(address);
  });

  it("shows where the page is and not where it is going", async () => {
    const id = await bar();
    expect(field()).toHaveValue("example.com/plans");
    // A page can start this itself, and stays on screen meanwhile.
    await hear(changed(id, address, { loading: true }));
    expect(field()).toHaveValue("example.com/plans");
    await hear(changed(id, "https://bank.example/in"));
    expect(field()).toHaveValue("bank.example/in");
  });

  it("knows no address of a link that has not arrived", async () => {
    const id = openPage("c1", { url: address });
    render(<BrowserBar id={id} />);
    expect(field()).toHaveValue("");
    await hear(changed(id, address));
    expect(field()).toHaveValue("example.com/plans");
  });

  it("keeps what the person typed while it loads, and no longer", async () => {
    const id = await bar();
    const going = { loading: true, onItsWay: true };
    const goToTheBank = async () => {
      await userEvent.click(field());
      await userEvent.keyboard("bank.example{Enter}");
      act(() => field().blur());
      expect(field()).toHaveValue("bank.example");
    };
    await goToTheBank();
    await hear(changed(id, address, going));
    // The old page goes on meanwhile, and that ends nothing.
    await hear(changed(id, "https://example.com/other", going));
    expect(field()).toHaveValue("bank.example");
    await hear(changed(id, "https://bank.example/in"));
    expect(field()).toHaveValue("bank.example/in");

    // Stopped, so it stays where it is.
    await goToTheBank();
    await hear(changed(id, "https://bank.example/in"));
    expect(field()).toHaveValue("bank.example/in");
  });

  it("does not stand over a page that put its own load in the place of the person's", async () => {
    const id = await bar();
    // Such a page never stops loading.
    await hear(changed(id, address, { loading: true }));
    await userEvent.click(field());
    await userEvent.keyboard("bank.example{Enter}");
    act(() => field().blur());
    await hear(changed(id, address, { loading: true, title: "Your bank" }));
    expect(field()).toHaveValue("example.com/plans");
  });

  it("names what did not open, and takes another address from there", async () => {
    const id = await bar();
    const down = "https://down.example/";
    await hear({ type: "failed", page: id, address: down, words: "No" });
    expect(field()).toHaveValue("down.example");
    expect(button("Back")).toBeEnabled();
    await userEvent.click(field());
    await userEvent.keyboard("up.example{Enter}");
    expect(field()).toHaveValue("up.example");
  });

  it("does not take away what somebody is typing, but forgets it when they leave", async () => {
    const id = await bar();
    await userEvent.click(field());
    await userEvent.keyboard("exam");
    await hear(changed(id, "https://example.com/other"));
    expect(field()).toHaveValue("exam");
    act(() => field().blur());
    expect(field()).toHaveValue("example.com/other");
  });

  it("has the cursor on an empty page, and with the key from a page", async () => {
    const id = openPage("c1", { url: "about:blank" });
    const { unmount } = render(<BrowserBar id={id} />);
    expect(field()).toHaveFocus();
    expect(field()).toHaveValue("");
    // Only once: the arrow keys lead through the tabs.
    unmount();
    render(<BrowserBar id={id} />);
    expect(field()).not.toHaveFocus();
  });

  it("gets the cursor with the key from a page", async () => {
    const id = await bar();
    await hear({ type: "key", page: id, key: "address" });
    expect(field()).toHaveFocus();
    expect(field()).toHaveValue(address);
  });

  it("can only be read where the address is fixed", async () => {
    await bar({ isAddressFixed: true });
    expect(field()).toHaveAttribute("readonly");
    await userEvent.click(field());
    await userEvent.keyboard("bank.example{Enter}");
    expect(app.asked.filter(([what]) => what === "move")).toEqual([]);
  });
});

it("shows nothing for a page that is gone", async () => {
  const id = await bar();
  await hear({ type: "closed", page: id });
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
