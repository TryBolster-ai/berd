import { type NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { FaIcon } from "../../../../../components/FaIcon";
import { DatabaseFrame } from "../../../../database/frame/DatabaseFrame";
import { newId } from "../../../../database/model";
import { databaseActions } from "../../../../database/store/actions";
import { canDo } from "../../../../types";
import { fileOf, useFile } from "../../../../useFiles";
import { NO_ACCESS } from "../inline/common/files";
import type { OpenPage } from "../types";
import { BlockName } from "./BlockName";
import { InTrash } from "./InTrash";
import { PickDatabase } from "./PickDatabase";
import "./database.css";

/** A database in the text of a page. Everyone who may write in the page still needs
    their own right to the database: it can be from somewhere else. */
export function DatabaseBlock({
  editor,
  node,
  extension,
  updateAttributes,
  selected,
}: NodeViewProps) {
  const page = extension.options.page as OpenPage;
  const { id, view, blockId } = node.attrs as {
    id: string | null;
    view: string | null;
    blockId: string;
  };
  const isSelected = selected ? "true" : undefined;
  const file = useFile(id ?? "");
  const isPageInTrash = useFile(page.id)?.trashed ?? false;

  if (!id)
    return (
      <NodeViewWrapper data-selected={isSelected} contentEditable={false}>
        {page.readOnly ? null : (
          <PickDatabase
            editor={editor}
            pageId={page.id}
            blockId={blockId}
            onPick={async (picked) => {
              // Its own views, so that filters here change nothing where it lives.
              const place = newId();
              updateAttributes({ id: picked, view: place });
              // Views are kept in the database. Whoever may only look at it shows the
              // ones it has.
              const source = fileOf(picked);
              if (!source || !canDo(source, "editor")) return;
              await databaseActions.change(picked, {
                do: "view.add",
                view: { id: newId(), type: "table", place },
              });
            }}
          />
        )}
      </NodeViewWrapper>
    );
  // With the page in the trash everything in it is too, and can still be looked at.
  if (file?.trashed && !isPageInTrash)
    return (
      <NodeViewWrapper data-selected={isSelected} contentEditable={false}>
        <InTrash file={file} readOnly={page.readOnly} />
      </NodeViewWrapper>
    );
  return (
    <NodeViewWrapper data-selected={isSelected} contentEditable={false}>
      <DatabaseFrame
        databaseId={id}
        readOnly={page.readOnly}
        place={view}
        inPage
        top={
          <BlockName
            editor={editor}
            blockId={blockId}
            id={id}
            isLinked={view !== null}
            page={page}
          />
        }
        missing={
          <p className="b-db-gone">
            <FaIcon name="database" className="h-4 w-4" />
            {NO_ACCESS}
          </p>
        }
      />
    </NodeViewWrapper>
  );
}
