import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLeavePeek } from "../database/peek/useLeavePeek";
import { peekActions, usePeek } from "../database/peek/usePeek";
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
