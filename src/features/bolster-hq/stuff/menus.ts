import { hasFileServer } from "../files/api";
import { ask } from "../files/drive/dialogs";
import { newEntries } from "../files/drive/NewMenu";
import { afterMenu, type MenuEntry } from "../files/ui/Menu";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { StuffDialog } from "./dialogs";
import {
  canGoBack,
  FILES,
  fileThingId,
  isFolder,
  isSection,
  movesBy,
  type StuffTree,
} from "./tree";
import { stuffActions } from "./useStuff";

/** What the menus work with. */
export interface StuffMenu {
  tree: StuffTree;
  /** What the company calls Stuff. */
  title: string;
  /** Whether this person may change the sidebar. Everyone else can still make things,
      which then are where they belong by themselves. */
  mayArrange: boolean;
  mayAddProducts: boolean;
  openDialog: (dialog: StuffDialog) => void;
  put: (id: string, into: string | null) => void;
}

const LINE = "line" as const;
const when = (is: boolean, ...entries: MenuEntry[]) => (is ? entries : []);

/** Everything new, in a folder or section, or where it belongs when `into` is null. */
export function addEntries(
  into: string | null,
  { mayArrange, mayAddProducts, openDialog, put }: StuffMenu,
): MenuEntry[] {
  const open = (kind: StuffDialog["kind"]) =>
    afterMenu(() => openDialog({ kind, into } as StuffDialog));
  return [
    ...when(mayArrange, {
      label: "Folder",
      icon: "folderPlus",
      onSelect: open("folder"),
    }),
    { label: "Channel", icon: "hash", onSelect: open("channel") },
    ...when(hasFileServer(), {
      label: "File",
      icon: "fileText",
      items: newEntries({
        parentId: null,
        onMade: into ? (file) => put(fileThingId(file), into) : undefined,
      }),
    }),
    // Without a place it would only be in its channel, where it can be made as well.
    ...when(
      mayArrange,
      { label: "List", icon: "listCheck", onSelect: open("list") },
      { label: "Website", icon: "globe", onSelect: open("website") },
    ),
    // The marketplace puts what is added there at the end, whatever was right-clicked.
    ...when(mayArrange && into === null, {
      label: "App",
      icon: "grid",
      onSelect: () => useBolsterHqStore.getState().switchView("apps"),
    }),
    ...when(mayArrange && mayAddProducts, {
      label: "Product",
      icon: "box",
      onSelect: open("product"),
    }),
    ...when(mayArrange, LINE, {
      label: "Something already in HQ",
      icon: "search",
      onSelect: open("existing"),
    }),
  ];
}

/** Where something can go, for a right click on it. For files these follow what Files
    itself offers. */
export function placeEntries(
  { id, title: name }: { id: string; title: string },
  place: StuffMenu,
): MenuEntry[] {
  const { tree, title, mayArrange, openDialog } = place;
  if (!mayArrange) return [];
  const step = (label: string, by: 1 | -1): MenuEntry[] => {
    const moves = movesBy(tree, id, by);
    return when(moves !== null, {
      label,
      icon: by < 0 ? "arrowUp" : "arrowDown",
      onSelect: () => void stuffActions.put(moves ?? []),
    });
  };
  return [
    ...when(isFolder(id) || isSection(id), {
      label: "Add to it",
      icon: "plus",
      items: addEntries(id, place),
    }),
    {
      label: id.startsWith("file:")
        ? `Put in a ${title} folder`
        : "Put in a folder",
      icon: "folder",
      onSelect: afterMenu(() => openDialog({ kind: "place", id, title: name })),
    },
    ...step("Move up", -1),
    ...step("Move down", 1),
    ...when(canGoBack(tree, id), {
      label: backLabel(tree, id, title),
      icon: "undo",
      onSelect: () => void stuffActions.remove(id),
    }),
    ...when(
      isFolder(id),
      {
        label: "Rename",
        icon: "pencil",
        onSelect: afterMenu(() =>
          openDialog({ kind: "rename", id, title: name }),
        ),
      },
      LINE,
      {
        label: "Delete folder",
        icon: "trash",
        danger: true,
        onSelect: afterMenu(() => void deleteFolder(tree, id, name)),
      },
    ),
  ];
}

/** Says where it goes, because it does not go away. */
function backLabel(tree: StuffTree, id: string, title: string) {
  const home = id.startsWith("file:") ? FILES : tree.things.get(id)?.home;
  if (home === undefined) return `Take out of ${title}`;
  if (home === null) return "Take out of the folder";
  return `Put back in ${tree.things.get(home)?.title ?? title}`;
}

export async function deleteFolder(tree: StuffTree, id: string, name: string) {
  const agreed =
    !tree.inside.has(id) ||
    (await ask({
      title: `Delete the folder “${name}”?`,
      text: [
        "It goes for everyone. What is in it stays, and moves to where the folder is now.",
      ],
      confirm: "Delete folder",
    }));
  if (agreed) await stuffActions.remove(id);
}
