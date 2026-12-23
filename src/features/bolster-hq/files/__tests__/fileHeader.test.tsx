import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { FileHeader } from "../screen/FileHeader";
import { useFiles } from "../useFiles";
import { byId, fileWith } from "./driveFiles";

it("a file has a way back to the folder it is in, and a deep path folds", async () => {
  const user = userEvent.setup();
  const names = ["Customers", "Acme", "Drawings"];
  const folders = names.map((title, i) =>
    fileWith({
      id: title,
      title,
      kind: "folder",
      parentId: names[i - 1] ?? null,
    }),
  );
  const plan = fileWith({ id: "plan", title: "Plan", parentId: "Drawings" });
  useFiles.setState({ loaded: true, files: byId(...folders, plan) });
  render(<FileHeader file={plan} onShare={() => {}} />);

  // Nothing has a width here, so there is room for none of them.
  expect(screen.queryByRole("button", { name: "Acme" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Folders in between" }));
  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual(names);
  await user.click(screen.getByRole("menuitem", { name: "Acme" }));
  expect(useBolsterHqStore.getState().activeFileId).toBe("Acme");

  await user.click(screen.getByRole("button", { name: "Back to Drawings" }));
  expect(useBolsterHqStore.getState().activeFileId).toBe("Drawings");
});
