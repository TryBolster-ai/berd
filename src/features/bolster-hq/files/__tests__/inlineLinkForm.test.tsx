import { fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { LinkForm } from "../editors/page/features/inline/links/LinkForm";
import { editLink } from "../editors/page/features/inline/links/linkState";
import type { HqFile } from "../types";
import { fileActions, useFiles } from "../useFiles";
import { fileWith } from "./driveFiles";
import { goTo, openWith, textOf } from "./inlinePage";

it("makes one new page, however often Enter is pressed while it is made", async () => {
  useFiles.setState({ files: {}, loaded: true });
  let done = (_file: HqFile) => {};
  const create = vi
    .spyOn(fileActions, "create")
    .mockReturnValue(new Promise<HqFile>((resolve) => (done = resolve)));
  const editor = openWith("See the plan");
  goTo(editor, "plan", true);
  const page = { id: "p", readOnly: false, file: () => fileWith({ id: "p" }) };
  render(<LinkForm editor={editor} page={page} />);
  act(() => void editLink(editor));

  const field = screen.getByRole("combobox");
  fireEvent.change(field, { target: { value: "Launch" } });
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(create).toHaveBeenCalledTimes(1);
  await act(async () => done(fileWith({ id: "new", title: "Launch" })));
  expect(textOf(editor)).toMatch(/^See the \[plan\]\(.*#file=new\)$/);
  expect(screen.queryByRole("combobox")).toBeNull();
  editor.destroy();
  vi.restoreAllMocks();
});
