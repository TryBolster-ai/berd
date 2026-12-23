import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { useLeavePeek } from "../database/peek/useLeavePeek";
import { peekActions, usePeek } from "../database/peek/usePeek";
import { NewComment } from "../panels/comments/NewComment";
import { FilePanel } from "../screen/FilePanel";
import { openFileActions, useOpenFile } from "../screen/useOpenFile";
import { usePanels } from "../screen/usePanels";
import { useFiles } from "../useFiles";
import { databaseFile, row } from "./databaseRows";
import { byId } from "./driveFiles";

vi.mock("../panels/CommentsPanel", () => ({
  CommentsPanel: ({ file }: { file: { id: string } }) => (
    <button type="button">Comments on {file.id}</button>
  ),
}));

/* The comments, the history and the agent beside a database and beside a row that is
   open in it. */

const database = databaseFile();
const attic = row("Attic", {});
beforeEach(() => {
  useFiles.setState({ loaded: true, files: byId(database, attic) });
  openFileActions.reset(database.id);
});
afterEach(() => {
  vi.unstubAllGlobals();
  act(() => {
    peekActions.close();
    peekActions.setPanelPlace(null);
    openFileActions.setPanel(null);
  });
});
const buttons = (file: typeof attic) =>
  renderHook(() => usePanels(file)).result.current;
const isOn = (file: typeof attic) =>
  buttons(file)
    .filter((b) => b.isOn)
    .map((b) => b.id);
const press = ([first]: ReturnType<typeof buttons>) => act(first.toggle);

it("the buttons above a row are about the row, and those of its database are not", () => {
  peekActions.open("view", attic.id, "side");
  openFileActions.reset(attic.id);
  press(buttons(attic));
  expect(isOn(attic)).toEqual(["comments"]);
  expect(isOn(database)).toEqual([]);

  // Asked above the database, it is about the database, and the row makes room.
  press(buttons(database));
  expect(usePeek.getState().id).toBeNull();
  expect(useOpenFile.getState().panel).toBe("comments");
});

it("the panel is about the open row, and goes into one that lies over the file", () => {
  openFileActions.reset(attic.id);
  openFileActions.setPanel("comments");
  const view = render(<FilePanel file={database} />);
  expect(screen.getByText("Comments on Attic")).toBeTruthy();
  expect(view.container.querySelector("aside")).not.toBeNull();

  const place = document.body.appendChild(document.createElement("div"));
  act(() => peekActions.setPanelPlace(place));
  expect(place.querySelector("aside")?.textContent).toBe("Comments on Attic");
  expect(view.container.querySelector("aside")).toBeNull();
  place.remove();
});

it("Escape closes the panel that the keys are in, and then the row", async () => {
  const user = userEvent.setup();
  openFileActions.reset(attic.id);
  openFileActions.setPanel("comments");
  peekActions.open("view", attic.id, "side");
  renderHook(() => useLeavePeek({ current: null }));
  render(<FilePanel file={database} />);
  await user.click(screen.getByRole("button"));

  await user.keyboard("{Escape}");
  expect(useOpenFile.getState().panel).toBeNull();
  expect(usePeek.getState().id).toBe(attic.id);
  await user.keyboard("{Escape}");
  expect(usePeek.getState().id).toBeNull();
});

/** A window for which these media queries are true. */
const windowThat = (...queries: string[]) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: queries.some((q) => query.includes(q)),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

it("a comment on nothing in particular can be written right away", () => {
  windowThat("pointer: fine");
  render(<NewComment file={database} />);
  const box = screen.getByRole("textbox");
  expect(document.activeElement).not.toBe(box);
  act(() => openFileActions.startComment(null));
  expect(document.activeElement).toBe(box);

  // Asked again after they went back to the file.
  act(() => box.blur());
  act(() => openFileActions.startComment(null));
  expect(document.activeElement).toBe(box);
});

it("the button above a file opens the comments to write, and on a phone to read", () => {
  const toggle = () => press(buttons(database));
  windowThat("pointer: fine");
  toggle();
  expect(useOpenFile.getState()).toMatchObject({
    panel: "comments",
    askedToComment: 1,
  });
  toggle();
  windowThat("pointer: coarse");
  toggle();
  expect(useOpenFile.getState()).toMatchObject({
    panel: "comments",
    askedToComment: 0,
  });
});

it("with text selected the button is for a comment on that, unless they may only look", () => {
  windowThat("pointer: fine");
  const chosen = { text: "two words", anchor: { quote: "two words" } };
  openFileActions.register({ selection: () => chosen });
  press(buttons(database));
  expect(useOpenFile.getState().commentOn).toEqual(chosen);

  openFileActions.reset(database.id);
  act(() => openFileActions.setPanel(null));
  openFileActions.register({ selection: () => chosen });
  press(buttons({ ...database, role: "viewer" }));
  expect(useOpenFile.getState()).toMatchObject({
    panel: "comments",
    commentOn: null,
  });
});

const isFolded = () => useBolsterHqStore.getState().sidebarCollapsed;
const fold = (sidebarCollapsed: boolean) =>
  act(() => useBolsterHqStore.setState({ sidebarCollapsed }));
const show = (panel: "comments" | null) =>
  act(() => openFileActions.setPanel(panel));

it("on a small laptop the sidebar makes room for a panel, and comes back", () => {
  windowThat("max-width: 1199px");
  render(<FilePanel file={database} />);
  expect(isFolded()).toBe(false);
  show("comments");
  expect(isFolded()).toBe(true);
  show(null);
  expect(isFolded()).toBe(false);

  // Whoever needs it meanwhile keeps it, and may fold it away again.
  show("comments");
  fold(false);
  fold(true);
  show(null);
  expect(isFolded()).toBe(true);

  // It was away before the panel came.
  show("comments");
  show(null);
  expect(isFolded()).toBe(true);
  fold(false);
});

it("with room for all of them the sidebar stays", () => {
  windowThat("pointer: fine");
  render(<FilePanel file={database} />);
  show("comments");
  expect(isFolded()).toBe(false);
});
