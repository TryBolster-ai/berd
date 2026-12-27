import { toast } from "sonner";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileApi } from "../api";
import { newFrom, saveAsTemplate } from "../templates/actions";
import { hasPdf, printFile, savePdf } from "../pdfCopy";
import { canDo, type HqFile, titleOf } from "../types";
import { afterMenu, type MenuEntry } from "../ui/Menu";
import { useFiles } from "../useFiles";
import {
  copyFiles,
  copyLinks,
  deleteForever,
  hasTabs,
  makeNew,
  openInNewTab,
  restoreFiles,
  starFiles,
  trashFiles,
} from "./actions";
import { openDialog } from "./dialogs";
import { chooseFiles } from "./dropped";
import { keyName } from "./keyNames";
import { isCompanyTemplate } from "./places";
import { tellProblem } from "./tell";
import { isTouchScreen } from "./touch";
import { templateOf } from "./tree";
import { uploadVersion } from "./uploads";
import { downloadFiles } from "./zip";

/** What the place that shows the menu can do itself. */
export interface MenuPlace {
  /** Changes the name where it stands. Without it a dialog asks for the name. */
  onRename?: (file: HqFile) => void;
  onPreview?: () => void;
  /** Offers to add a page in it. For the sidebar. */
  addInside?: boolean;
  /** Names the keys that do the same. Only the list of files listens to them. */
  hasKeys?: boolean;
  /** This place has its own way to put them in a folder, so two would be one too many. */
  ownMove?: boolean;
  /** What only this place can do with them. Comes last. */
  more?: MenuEntry[];
}

const LINE = "line" as const;

const withoutKeys = (entry: MenuEntry): MenuEntry =>
  entry === LINE ? entry : { ...entry, keys: undefined };

/** Leaves out groups with nothing in them. */
const groups = (...lists: (MenuEntry | false)[][]): MenuEntry[] =>
  lists
    .map((list) => list.filter((e): e is MenuEntry => e !== false))
    .filter((list) => list.length > 0)
    .flatMap((list, i) => (i > 0 ? [LINE, ...list] : list));

export const askNewVersion = async (file: HqFile) => {
  const [chosen] = await chooseFiles({
    multiple: false,
    // Another kind would not open with this name.
    accept: file.ext ? `.${file.ext}` : "",
  });
  if (chosen) uploadVersion(file, chosen);
};

/** Everything one can do with these files. What the server would refuse is left
    out. */
export function fileEntries(
  files: HqFile[],
  place: MenuPlace = {},
): MenuEntry[] {
  const entries = groups(allEntries(files, place), place.more ?? []);
  return place.hasKeys && !isTouchScreen() ? entries : entries.map(withoutKeys);
}

function allEntries(
  files: HqFile[],
  { onRename, onPreview, addInside = false, ownMove = false }: MenuPlace,
): MenuEntry[] {
  const [first] = files;
  if (!first) return [];
  const one = files.length === 1;
  const mayAll = (role: "editor" | "owner") =>
    files.every((f) => canDo(f, role));

  if (files.every((f) => f.trashed))
    return groups(
      [
        mayAll("editor") && {
          label: "Restore",
          icon: "undo",
          onSelect: () => void restoreFiles(files),
        },
      ],
      [
        mayAll("owner") && {
          label: "Delete forever",
          icon: "trash",
          danger: true,
          onSelect: afterMenu(() => void deleteForever(files)),
        },
      ],
    );

  const { activeFileId, view, openFile } = useBolsterHqStore.getState();
  const all = useFiles.getState().files;
  // Its place is in the gallery of templates, and only there.
  const isTemplate = one && isCompanyTemplate(all, first);
  const inTemplate = files.some((f) => templateOf(all, f));
  const isOpen = view === "file" && activeFileId === first.id;
  const hasPages = one && isOpen && hasPdf(first);
  const starred = files.every((f) => f.starredAt);
  const hasBytes = !["page", "folder", "database"].includes(first.kind);
  return groups(
    [
      one &&
        !isOpen && {
          label: "Open",
          icon: first.kind === "folder" ? "folderOpen" : "eye",
          keys: keyName("Enter"),
          onSelect: () => openFile(first.id),
        },
      one &&
        hasTabs() && {
          label: "Open in new tab",
          icon: "external",
          keys: keyName("Mod+Enter"),
          onSelect: () => openInNewTab(first),
        },
      one &&
        Boolean(onPreview) && {
          label: "Preview",
          icon: "expand",
          keys: "Space",
          onSelect: onPreview && afterMenu(onPreview),
        },
    ],
    [
      isTemplate && {
        label: "New from this template",
        icon: "plus",
        onSelect: () => void newFrom(first.id, { parentId: null }),
      },
      one &&
        addInside &&
        canDo(first, "editor") && {
          label: "Add a page inside",
          icon: "plus",
          onSelect: () => void makeNew("page", { parentId: first.id }),
        },
    ],
    [
      one && {
        label: first.everyone === null ? "Invite people" : "Share",
        icon: "userPlus",
        keys: keyName("Mod+Alt+A"),
        onSelect: afterMenu(() =>
          openDialog({ kind: "share", fileId: first.id }),
        ),
      },
      one &&
        canDo(first, "owner") &&
        !first.trashed && {
          label:
            first.everyone === null
              ? "Make public (company-wide)"
              : "Make private (only me)",
          icon: first.everyone === null ? "globe" : "lock",
          onSelect: () => {
            const makePrivate = first.everyone !== null;
            void fileApi
              .share(
                first.id,
                makePrivate
                  ? { access: "private" }
                  : { access: "public", everyone: "editor" },
              )
              .then(() => {
                void useFiles.getState().refresh();
                toast.message(
                  makePrivate
                    ? `“${titleOf(first)}” is now private (use Invite people to share)`
                    : `“${titleOf(first)}” is now public for everyone`,
                );
              })
              .catch(tellProblem);
          },
        },
      {
        label: one ? "Copy link" : "Copy links",
        icon: "link",
        onSelect: () => void copyLinks(files),
      },
    ],
    [
      one &&
        mayAll("editor") && {
          label: "Rename",
          icon: "pencil",
          keys: "F2",
          onSelect: afterMenu(() =>
            onRename
              ? onRename(first)
              : openDialog({ kind: "rename", fileId: first.id }),
          ),
        },
      one &&
        mayAll("editor") && {
          label: "Change icon",
          icon: "smile",
          onSelect: afterMenu(() =>
            openDialog({ kind: "icon", fileId: first.id }),
          ),
        },
      !inTemplate && {
        label: starred ? "Remove star" : "Star",
        icon: "star",
        keys: keyName("Mod+Alt+S"),
        onSelect: () => void starFiles(files, !starred),
      },
      mayAll("editor") &&
        !ownMove &&
        !isTemplate && {
          label: "Move to",
          icon: "move",
          keys: keyName("Mod+Alt+M"),
          onSelect: afterMenu(() => openDialog({ kind: "move", files })),
        },
      {
        label: one ? "Make a copy" : "Make copies",
        icon: "copy",
        onSelect: () => void copyFiles(files),
      },
      one &&
        !inTemplate &&
        (first.kind === "page" || first.kind === "database") && {
          label: "Save as template",
          icon: "penTool",
          onSelect: () => void saveAsTemplate(first),
        },
    ],
    [
      {
        label: one && first.kind !== "folder" ? "Download" : "Download as zip",
        icon: "download",
        onSelect: () => void downloadFiles(files).catch(tellProblem),
      },
      // Of a page the browser makes a PDF, in its window for printing. Of a document, a
      // spreadsheet and slides only the open editor can, so there are two entries, and
      // only for the one on screen. These had the key for printing and nothing to see.
      // The viewer for PDFs has a button of its own.
      one &&
        isOpen &&
        first.kind === "page" && {
          label: "Print or save as PDF",
          icon: "print",
          onSelect: afterMenu(() => window.print()),
        },
      hasPages && {
        label: "Download as PDF",
        icon: "file",
        onSelect: () => void savePdf(first).catch(tellProblem),
      },
      hasPages && {
        label: "Print",
        icon: "print",
        onSelect: afterMenu(() => void printFile(first).catch(tellProblem)),
      },
      one &&
        hasBytes &&
        mayAll("editor") && {
          label: "Upload a new version",
          icon: "upload",
          onSelect: () => void askNewVersion(first),
        },
    ],
    [
      mayAll("editor") && {
        label: "Move to trash",
        icon: "trash",
        keys: keyName("Delete"),
        danger: true,
        onSelect: () => void trashFiles(files),
      },
    ],
  );
}
