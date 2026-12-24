import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import { RowProperties } from "../../../database/RowProperties";
import type { HqFile } from "../../../types";
import { addIcon } from "../../../ui/IconChoices";
import { Popup } from "../../../ui/Menu";
import { CoverChoices } from "./cover/CoverChoices";
import { readCover } from "./cover/cover";
import { PageCover } from "./cover/PageCover";
import { LinkedFrom } from "./LinkedFrom";
import { PageIcon } from "./PageIcon";
import { PageOptions } from "./PageOptions";
import { Title } from "./title/Title";
import "./header.css";

/** Everything above the text of a page: its cover, icon, name, what a database keeps
    of it and the pages that link to it. */
export function PageHeader({
  file,
  readOnly,
  editor,
}: {
  file: HqFile;
  readOnly: boolean;
  editor: Editor | null;
}) {
  const [isIconOpen, setIsIconOpen] = useState(false);
  const [isCoverOpen, setIsCoverOpen] = useState(false);
  const hasCover = readCover(file.cover) !== null;
  return (
    <div className="b-page-top">
      <PageCover file={file} readOnly={readOnly} />
      <PageIcon
        file={file}
        readOnly={readOnly}
        isOpen={isIconOpen}
        onOpen={setIsIconOpen}
      />
      {/* Shows when the mouse is near, and always on touch and for the keyboard. */}
      <div
        className="b-page-top-buttons"
        data-open={isIconOpen || isCoverOpen || undefined}
      >
        {!readOnly && !file.icon && (
          <button
            type="button"
            className="b-page-top-button"
            onClick={async () => {
              await addIcon(file);
              setIsIconOpen(true);
            }}
          >
            <FaIcon name="smile" className="h-3.5 w-3.5" />
            Add icon
          </button>
        )}
        {!readOnly && !hasCover && (
          <Popup
            open={isCoverOpen}
            onOpenChange={setIsCoverOpen}
            trigger={
              <button type="button" className="b-page-top-button">
                <FaIcon name="image" className="h-3.5 w-3.5" />
                Add cover
              </button>
            }
          >
            <CoverChoices file={file} onDone={() => setIsCoverOpen(false)} />
          </Popup>
        )}
        <PageOptions file={file} readOnly={readOnly} editor={editor} />
      </div>
      <Title key={file.id} file={file} readOnly={readOnly} editor={editor} />
      <LinkedFrom id={file.id} />
      <RowProperties file={file} readOnly={readOnly} />
    </div>
  );
}
