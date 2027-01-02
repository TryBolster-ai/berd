import { toast } from "sonner";
import { addAppsTo } from "../apps/addingTo";
import { openAppsLauncher } from "../apps/useApps";
import { webAddress } from "../apps/webAddress";
import {
  hostLabelOf,
  isAwayFromSaved,
  openWorkspaceTab,
  useWorkspaceBrowser,
} from "../browser/useWorkspaceBrowser";
import { removeDatabase } from "../databases/removeDatabase";
import {
  addScript,
  deleteScript,
  isRunning,
  SCRIPT,
  scriptOf,
} from "../databases/scripts/useScripts";
import { useDatabases } from "../databases/useDatabases";
import { hasFileServer } from "../files/api";
import { ask } from "../files/drive/dialogs";
import { newEntries } from "../files/drive/NewMenu";
import { canDo } from "../files/types";
import { afterMenu, type MenuEntry } from "../files/ui/Menu";
import { openExternalUrl } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { StuffDialog } from "./dialogs";
import {
  canGoBack,
  filesFolder,
  folderAround,
  fileOf,
  fileThingId,
  holds,
  isFolder,
  movesBy,
  type StuffTree,
  titleIn,
} from "./tree";
import { isNested } from "./moveTo";
import { stuffActions } from "./useStuff";

/** What the menus work with. */
export interface StuffMenu {
  tree: StuffTree;
  /** What the company calls Stuff. */
  title: string;
  /** Whether this person may change the sidebar. Everyone else can still make things,
      which then are loose at the top. */
  mayArrange: boolean;
  mayAddProducts: boolean;
  openDialog: (dialog: StuffDialog) => void;
  put: (id: string, into: string | null) => void;
}

const LINE = "line" as const;
const when = (is: boolean, ...entries: MenuEntry[]) => (is ? entries : []);

/**
 * Everything new, in a folder, or loose at the top when `into` is null. In a folder of
 * Files, files and folders are made there in Files, for who may do that.
 *
 * Files are also made there from a folder that was made in one of Files. At the top of
 * Files everyone could open them, while they showed inside a private folder.
 */
export function addEntries(
  into: string | null,
  { tree, mayArrange, mayAddProducts, openDialog, put }: StuffMenu,
): MenuEntry[] {
  const folder = filesFolder(tree.files, into);
  const home = folderAround(tree, into);
  const mayAddFiles = !home || canDo(home, "editor");
  const open = (kind: StuffDialog["kind"]) =>
    afterMenu(() => openDialog({ kind, into } as StuffDialog));
  return [
    ...when(hasFileServer() ? mayAddFiles : mayArrange, {
      label: "Folder",
      icon: "folderPlus",
      onSelect: open("folder"),
    }),
    { label: "Channel", icon: "hash", onSelect: open("channel") },
    ...when(hasFileServer() && mayAddFiles, {
      label: "File",
      icon: "fileText",
      items: newEntries({
        parentId: home?.id ?? null,
        onMade:
          into && !folder ? (file) => put(fileThingId(file), into) : undefined,
      }),
    }),
    // Without a place a list would only be in its channel, where it can be made as well.
    ...when(
      mayArrange,
      { label: "List", icon: "listCheck", onSelect: open("list") },
      { label: "Website", icon: "globe", onSelect: open("website") },
    ),
    ...when(mayArrange, {
      label: "Tab / app",
      icon: "grid",
      onSelect: () => {
        openAppsLauncher();
        addAppsTo(
          into === null
            ? null
            : {
                title: titleIn(tree, into),
                put: (id) => put(`link:${id}`, into),
              },
        );
      },
    }),
    ...when(mayArrange && mayAddProducts, {
      label: "Product",
      icon: "box",
      onSelect: open("product"),
    }),
    ...when(mayArrange, {
      label: "Marketing",
      icon: "bolt",
      onSelect: open("marketing"),
    }),
    ...when(mayArrange, {
      label: "Social",
      icon: "send",
      onSelect: open("social"),
    }),
    ...when(mayArrange, {
      label: "Database",
      icon: "database",
      onSelect: open("database"),
    }),
    ...when(mayArrange, LINE, {
      label: "Something already in HQ",
      icon: "search",
      onSelect: open("existing"),
    }),
  ];
}

/** Where something can go, for a right click on it. For files these follow what Files
    itself offers, without its "Move to": this one does that too, see `moveTo`. */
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
    ...when(holds(tree, id), {
      label: "Add to it",
      icon: "plus",
      items: addEntries(id, place),
    }),
    {
      label: "Put in a folder",
      icon: "folder",
      onSelect: afterMenu(() => openDialog({ kind: "place", id, title: name })),
    },
    ...step("Move up", -1),
    ...step("Move down", 1),
    ...when(canGoBack(tree, id), {
      // At the top only what is not there by itself can be taken out.
      label: tree.places.get(id)?.parentId
        ? "Take out of the folder"
        : `Take out of ${title}`,
      icon: "undo",
      onSelect: () => void stuffActions.remove(id),
    }),
    ...when(
      id.startsWith("link:"),
      ...(() => {
        const linkId = id.slice("link:".length);
        const state = useBolsterHqStore.getState();
        const saved = state.sidebarItems.find((i) => i.id === linkId);
        const url = saved?.url ? webAddress(saved.url) : null;
        if (!saved || !url) return [];
        const fullItem = {
          ...saved,
          title: saved.title || name,
          position: saved.position ?? 0,
          hidden: saved.hidden ?? false,
        };
        const isAdmin = place.mayAddProducts;
        const isOwner =
          Boolean(saved.ownerId) && saved.ownerId === state.currentUserId;
        const mayTogglePrivacy =
          isAdmin || isOwner || (!saved.ownerId && mayArrange);
        const nav = useWorkspaceBrowser.getState().tabNav[saved.id];
        const away = Boolean(nav && isAwayFromSaved(url, nav.url));
        const liveUrl = away && nav ? nav.url : url;
        const linkEntries: MenuEntry[] = [
          ...(away && nav
            ? [
                {
                  label: `Return to ${hostLabelOf(url)}`,
                  icon: "undo" as const,
                  onSelect: () =>
                    useWorkspaceBrowser.getState().returnTabToSaved({
                      id: saved.id,
                      title: fullItem.title,
                      url,
                      appId: saved.appId,
                      sidebarItemId: saved.id,
                    }),
                },
                {
                  label: "Update saved tab location",
                  icon: "pin" as const,
                  onSelect: () => {
                    state.changeSidebar([
                      { item: fullItem, patch: { url: nav.url } },
                    ]);
                    toast.message(
                      `Updated saved location to ${hostLabelOf(nav.url)}`,
                    );
                  },
                },
                LINE,
              ]
            : []),
          {
            label: "Open in split view",
            icon: "panelRight",
            onSelect: () =>
              openWorkspaceTab(
                {
                  id: saved.id,
                  title: fullItem.title,
                  url: liveUrl,
                  appId: saved.appId,
                  sidebarItemId: saved.id,
                },
                "split",
              ),
          },
          {
            label: "Open in external browser",
            icon: "external",
            onSelect: () => void openExternalUrl(liveUrl),
          },
        ];
        if (mayTogglePrivacy) {
          linkEntries.push({
            label: saved.private
              ? "Make public (company-wide)"
              : "Make private (only me)",
            icon: saved.private ? "globe" : "lock",
            onSelect: () => {
              const nextPrivate = !saved.private;
              state.changeSidebar([
                {
                  item: fullItem,
                  patch: {
                    private: nextPrivate,
                    ownerId: saved.ownerId || state.currentUserId || undefined,
                  },
                },
              ]);
              toast.message(
                nextPrivate
                  ? `${fullItem.title} is now private to you`
                  : `${fullItem.title} is now public for everyone`,
              );
            },
          });
          if (saved.private) {
            linkEntries.push({
              label: "Invite people…",
              icon: "userPlus",
              onSelect: afterMenu(() =>
                openDialog({
                  kind: "inviteLink",
                  linkId: saved.id,
                  title: fullItem.title,
                }),
              ),
            });
          }
        }
        if (isAdmin && saved.appId && saved.appId !== "github") {
          const isCompanyAuth = saved.authScope !== "user";
          linkEntries.push({
            label: isCompanyAuth
              ? "Switch to individual sign-in"
              : "Switch to company-wide (Vault)",
            icon: isCompanyAuth ? "user" : "shield",
            onSelect: () => {
              const nextScope = isCompanyAuth ? "user" : "company";
              state.changeSidebar([
                { item: fullItem, patch: { authScope: nextScope } },
              ]);
              toast.message(
                nextScope === "company"
                  ? `${fullItem.title} now uses company-wide Vault credentials`
                  : `${fullItem.title} now requires individual sign-in`,
              );
            },
          });
        }
        return linkEntries;
      })(),
      {
        label: "Rename",
        icon: "pencil",
        onSelect: afterMenu(() =>
          openDialog({
            kind: "renameLink",
            linkId: id.slice("link:".length),
            title: name,
          }),
        ),
      },
      LINE,
      {
        label: "Unpin from sidebar",
        icon: "pin",
        danger: true,
        onSelect: afterMenu(() => {
          useBolsterHqStore
            .getState()
            .removeSidebarItem(id.slice("link:".length));
          if (tree.places.has(id)) void stuffActions.remove(id);
        }),
      },
    ),
    ...databaseEntries(id),
    ...when(
      isFolder(id),
      ...(() => {
        const folderPlace = tree.places.get(id);
        const currentUserId = useBolsterHqStore.getState().currentUserId;
        const isOwner =
          Boolean(folderPlace?.ownerId) &&
          folderPlace?.ownerId === currentUserId;
        const mayTogglePrivacy =
          place.mayAddProducts ||
          isOwner ||
          (!folderPlace?.ownerId && mayArrange);
        if (!mayTogglePrivacy) return [];
        const isPrivate = Boolean(folderPlace?.private);
        const folderEntries: MenuEntry[] = [
          {
            label: isPrivate
              ? "Make public (company-wide)"
              : "Make private (only me)",
            icon: isPrivate ? "globe" : "lock",
            onSelect: () => {
              void stuffActions.setAccess(id, { private: !isPrivate });
              toast.message(
                !isPrivate
                  ? `“${name}” is now private to you`
                  : `“${name}” is now public for everyone`,
              );
            },
          },
        ];
        if (isPrivate) {
          folderEntries.push({
            label: "Invite people…",
            icon: "userPlus",
            onSelect: afterMenu(() =>
              openDialog({ kind: "inviteFolder", id, title: name }),
            ),
          });
        }
        return folderEntries;
      })(),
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

/** What can be done with a script from its line under its database. A table there has
    nothing to offer. */
export function scriptEntries(
  id: string,
  openDialog: StuffMenu["openDialog"],
): MenuEntry[] {
  const script = id.startsWith(SCRIPT)
    ? scriptOf(id.slice(SCRIPT.length))
    : undefined;
  if (!script) return [];
  return [
    {
      label: "Rename",
      icon: "pencil",
      onSelect: afterMenu(() =>
        openDialog({
          kind: "renameScript",
          scriptId: script.id,
          title: script.name,
        }),
      ),
    },
    {
      label: "Delete script",
      icon: "trash",
      danger: true,
      disabled: isRunning(script),
      onSelect: afterMenu(() => void deleteScript(script.id)),
    },
  ];
}

/** Everyone who sees a database can have scripts for it. Only its owner removes it. */
function databaseEntries(id: string): MenuEntry[] {
  const db = useDatabases
    .getState()
    .databases.find((d) => `database:${d.id}` === id);
  if (!db) return [];
  return [
    LINE,
    {
      label: "New script",
      icon: "code",
      onSelect: () => void addScript(db.id),
    },
    ...when(db.role === "owner", {
      label: "Remove from HQ",
      icon: "trash",
      danger: true,
      onSelect: afterMenu(() => void removeDatabase(db)),
    }),
  ];
}

export async function deleteFolder(tree: StuffTree, id: string, name: string) {
  const inside = tree.inside.get(id);
  // Files says what is in its folders. So files that are in one there go back to it, and
  // none moves up into the one that this is in.
  const around = tree.parentOf.get(id) ?? null;
  const leaves = inside?.some(
    ({ file }) =>
      file &&
      (fileOf(tree.files, around) || (around === null && isNested(tree, file))),
  );
  const agreed =
    !inside ||
    (await ask({
      title: `Delete the folder “${name}”?`,
      text: [
        `It goes for everyone. What is in it stays, and moves to where the folder is now.${leaves ? " Files go back to where they are in Files." : ""}`,
      ],
      confirm: "Delete folder",
    }));
  if (agreed) await stuffActions.remove(id);
}
