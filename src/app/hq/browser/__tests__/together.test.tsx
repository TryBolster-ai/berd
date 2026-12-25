import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserBar } from "../BrowserBar";
import { PageView } from "../PageView";
import { closePagesOf, openPage } from "../pages";
import { changed } from "./examples";
import * as app from "./fakeBrowser";

vi.mock("@/shared/api/browser", () => import("./fakeBrowser"));

/* The bar and the page under it, as they stand in a tab. */

const at = { at: { x: 500, y: 40, width: 640, height: 700, zoom: 1 } };
const field = () => screen.getByRole("textbox", { name: "Address" });

beforeEach(() => {
  vi.clearAllMocks();
  app.asked.length = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(500, 40, 640, 700),
  );
  document.elementFromPoint = () => screen.queryByRole("application");
});
afterEach(() => act(async () => closePagesOf("c1")));

function tab(address: string) {
  const id = openPage("c1", { url: address });
  render(
    <StrictMode>
      <textarea aria-label="Message" />
      <BrowserBar id={id} />
      <PageView id={id} />
    </StrictMode>,
  );
  return id;
}

it("opens what is typed on an empty page, and gives it the keyboard once it is on screen", async () => {
  const id = tab("about:blank");
  expect(field()).toHaveFocus();
  await userEvent.keyboard("localhost:5173{Enter}");
  await waitFor(() => expect(app.asked.at(-1)).toEqual(["focus", id]));
  expect(app.asked).toContainEqual([
    "open",
    id,
    { url: "http://localhost:5173/" },
    at,
  ]);
  act(() => app.tell({ type: "hasKeyboard", page: id }));
  expect(field()).not.toHaveFocus();
  expect(field()).toHaveValue("localhost:5173");
});

it("leaves the keyboard with somebody who writes elsewhere by then", async () => {
  tab("about:blank");
  let placed = () => {};
  app.placeBrowserPage.mockImplementationOnce(async () => {
    await new Promise<void>((done) => {
      placed = done;
    });
  });
  await userEvent.keyboard("localhost:5173{Enter}");
  await userEvent.click(screen.getByRole("textbox", { name: "Message" }));
  await act(async () => placed());
  await act(() => new Promise((done) => setTimeout(done, 60)));
  expect(app.focusBrowserPage).not.toHaveBeenCalled();
});

it("goes on from a page that did not open", async () => {
  const id = tab("https://example.com/");
  await act(async () => app.tell(changed(id, "https://example.com/")));
  const down = "https://down.example/";
  act(() =>
    app.tell({ type: "failed", page: id, address: down, words: "No answer" }),
  );
  await waitFor(() => expect(app.asked.at(-1)).toEqual(["place", id, "away"]));
  await userEvent.click(field());
  await userEvent.keyboard("up.example{Enter}");
  await waitFor(() => expect(app.asked.at(-1)).toEqual(["focus", id]));
  expect(app.asked).toContainEqual([
    "move",
    id,
    { to: { url: "https://up.example/" } },
  ]);
  expect(app.asked).toContainEqual(["place", id, at]);
});
