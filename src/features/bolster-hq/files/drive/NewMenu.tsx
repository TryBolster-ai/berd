import type { ReactNode } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { NewFileKind } from "../types";
import { useOffice } from "../hasOffice";
import { afterMenu, DropMenu, type MenuEntry } from "../ui/Menu";
import { type Destination, makeNew } from "./actions";
import { openDialog } from "./dialogs";
import { chooseFiles, fromFiles } from "./dropped";
import { tellProblem } from "./tell";
import { uploadTo } from "./uploads";
import { driveActions } from "./useDrive";

const bring = async (to: Destination, folder: boolean) => {
  const chosen = await chooseFiles({ folder });
  if (chosen.length) await uploadTo(fromFiles(chosen), to);
};

/** A folder gets its name where it stands in the list, and everything else opens. The
    list shows first when the menu was opened beside something else, as in the sidebar. */
async function make(kind: NewFileKind, to: Destination) {
  const file = await makeNew(kind, to);
  if (file?.kind !== "folder") return;
  useBolsterHqStore.getState().openFile(to.parentId);
  driveActions.nameNew(file.id, to);
}

/** Everything new, also for a right click on empty space. */
export function newEntries(to: Destination): MenuEntry[] {
  const kind = (
    label: string,
    icon: Extract<MenuEntry, object>["icon"],
    of: NewFileKind,
  ): MenuEntry => ({ label, icon, onSelect: () => void make(of, to) });
  return [
    kind("Page", "fileText", "page"),
    ...(useOffice.getState().isThere
      ? [
          kind("Document", "fileWord", "document"),
          kind("Spreadsheet", "fileExcel", "sheet"),
          kind("Slides", "filePowerpoint", "slides"),
        ]
      : []),
    kind("Database", "table", "database"),
    {
      label: "From a template",
      icon: "penTool",
      onSelect: afterMenu(() => openDialog({ kind: "templates", to })),
    },
    "line",
    kind("Folder", "folderPlus", "folder"),
    "line",
    {
      label: "Upload files",
      icon: "upload",
      onSelect: () => void bring(to, false).catch(tellProblem),
    },
    {
      label: "Upload folder",
      icon: "folderOpen",
      onSelect: () => void bring(to, true).catch(tellProblem),
    },
    // Brings a whole workspace, and does not say what is new.
    ...(to.onMade
      ? []
      : [
          {
            label: "Import from Notion or Drive",
            icon: "import",
            onSelect: afterMenu(() =>
              openDialog({ kind: "import", parentId: to.parentId }),
            ),
          } satisfies MenuEntry,
        ]),
  ];
}

export function NewMenu({
  to,
  children,
  align,
}: {
  to: Destination;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <DropMenu entries={newEntries(to)} align={align}>
      {children}
    </DropMenu>
  );
}
