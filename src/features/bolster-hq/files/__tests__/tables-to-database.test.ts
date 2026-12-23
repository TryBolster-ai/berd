import type { Editor } from "@tiptap/core";
import { beforeEach, expect, it, vi } from "vitest";
import * as said from "../drive/tell";
import { putTable } from "../editors/page/features/tables/putTable";
import { toDatabase } from "../editors/page/features/tables/toDatabase";
import type { OpenPage } from "../editors/page/features/types";
import { fileActions } from "../useFiles";
import { open } from "./blocksPage";
import { fileWith } from "./driveFiles";

const page = { id: "page" } as OpenPage;
const kinds = (editor: Editor) =>
  editor.getJSON().content?.map((block) => block.type) ?? [];
const idOfTable = (editor: Editor): string => {
  let id = "";
  editor.state.doc.forEach((block) => {
    if (block.type.name === "table") id = block.attrs.blockId;
  });
  return id;
};

let editor: Editor;
beforeEach(() => {
  editor = open("");
  putTable(editor);
  vi.spyOn(fileActions, "trash").mockResolvedValue(fileWith({ id: "made" }));
  vi.spyOn(fileActions, "create").mockResolvedValue(
    fileWith({ id: "made", kind: "database" }),
  );
});

it("a table becomes a database in its place", async () => {
  await toDatabase(editor, page, idOfTable(editor));
  expect(kinds(editor)).toContain("database");
  expect(kinds(editor)).not.toContain("table");
  expect(fileActions.trash).not.toHaveBeenCalled();
});

it("stays a table when someone writes in it meanwhile", async () => {
  const tell = vi.spyOn(said, "tell").mockReturnValue("");
  vi.spyOn(fileActions, "create").mockImplementation(async () => {
    editor.commands.insertContent("late words");
    return fileWith({ id: "made", kind: "database" });
  });
  await toDatabase(editor, page, idOfTable(editor));
  expect(kinds(editor)).toContain("table");
  expect(editor.getText()).toContain("late words");
  expect(fileActions.trash).toHaveBeenCalledWith("made");
  expect(tell).toHaveBeenCalledOnce();
});
