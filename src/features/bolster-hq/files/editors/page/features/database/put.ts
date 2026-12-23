import type { Editor } from "@tiptap/core";
import { startingProps, type ViewType } from "../../../../database/model";
import { tellProblem } from "../../../../drive/tell";
import { fileActions } from "../../../../useFiles";
import { putBlock } from "../inline/common/blocks";
import { openHqFile } from "../inline/common/files";
import { keepPlace } from "../inline/common/held";
import type { OpenPage } from "../types";
import { goOnIn } from "./goOn";

const make = (page: OpenPage, type: ViewType) =>
  fileActions.create({
    kind: "database",
    title: "",
    parentId: page.id,
    props: { ...startingProps(type) },
  });

/** A new database in the page, where someone was writing. It is a file in the page, so
    it has the same people, and it can be opened by itself. */
export async function putDatabase(
  editor: Editor,
  page: OpenPage,
  type: ViewType,
) {
  const place = keepPlace(editor, editor.state.selection.from);
  try {
    const file = await make(page, type);
    const at = place();
    if (at !== null)
      goOnIn(
        editor,
        putBlock(editor, { type: "database", attrs: { id: file.id } }, at),
      );
  } catch (err) {
    tellProblem(err);
  }
}

/** The same, but in the page is only a line that leads to it. */
export async function putDatabasePage(editor: Editor, page: OpenPage) {
  const place = keepPlace(editor, editor.state.selection.from);
  try {
    const file = await make(page, "table");
    const at = place();
    if (at !== null)
      putBlock(editor, { type: "pageLink", attrs: { id: file.id } }, at);
    openHqFile(file.id);
  } catch (err) {
    tellProblem(err);
  }
}

/** A block that asks which database to show. */
export const putLinked = (editor: Editor) => {
  goOnIn(editor, putBlock(editor, { type: "database" }));
};
