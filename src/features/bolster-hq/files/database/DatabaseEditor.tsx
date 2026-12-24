import { useEffect, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { fileApi } from "../api";
import { PageIcon } from "../editors/page/header/PageIcon";
import { addIcon } from "../ui/IconChoices";
import { Title } from "../editors/page/header/title/Title";
import type { EditorProps } from "../editors/registry";
import { Notice } from "../ui/Notice";
import { openFileActions } from "../screen/useOpenFile";
import { DatabaseFrame } from "./frame/DatabaseFrame";
import { useSaveInHeader } from "./frame/NotSaved";
import { useDatabase } from "./store/useDatabase";
import "../editors/page/page.css";
import "../editors/page/header/header.css";

/** A database that fills the screen. Its name and icon are those of a page. */
export default function DatabaseEditor({ file, readOnly }: EditorProps) {
  const { id } = file;
  const [isIconOpen, setIconOpen] = useState(false);

  useSaveInHeader(id, useDatabase(id)?.pending ?? false);
  // The agent in the panel reads the rows as a table.
  useEffect(
    () => openFileActions.register({ read: () => fileApi.markdown(id) }),
    [id],
  );

  return (
    <DatabaseFrame
      databaseId={id}
      readOnly={readOnly}
      missing={<Notice title="This database is gone" />}
      top={
        <div className="b-page-top b-db-name">
          <PageIcon
            file={file}
            readOnly={readOnly}
            isOpen={isIconOpen}
            onOpen={setIconOpen}
          />
          {!readOnly && !file.icon && (
            <div className="b-page-top-buttons">
              <button
                type="button"
                className="b-page-top-button"
                onClick={async () => {
                  await addIcon(file);
                  setIconOpen(true);
                }}
              >
                <FaIcon name="smile" className="h-3.5 w-3.5" />
                Add icon
              </button>
            </div>
          )}
          <Title file={file} readOnly={readOnly} editor={null} />
        </div>
      }
    />
  );
}
