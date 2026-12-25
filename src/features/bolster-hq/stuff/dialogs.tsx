import { useState } from "react";
import { AddLinkDialog } from "../apps/AddLinkDialog";
import { newLink } from "../apps/newLink";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { useMyChannels } from "../components/sidebar/SidebarChannels";
import { FileIcon } from "../files/FileIcon";
import { canMoveTo } from "../files/drive/moves";
import { tellProblem } from "../files/drive/tell";
import { isListed } from "../files/drive/tree";
import { type HqFile, titleOf } from "../files/types";
import { fileActions } from "../files/useFiles";
import { AddProductDialog } from "../products/AddProductDialog";
import { sendChanges, useBolsterHqStore } from "../store/useBolsterHqStore";
import type { SidebarItem } from "../types";
import { INPUT_CLASS, Labelled } from "../workflows/fields";
import { ListDialog } from "../workflows/ListDialog";
import {
  type Container,
  allAround,
  containers,
  FILES,
  filesFolder,
  fileThingId,
  folderAround,
  isFileId,
  isHome,
  isSection,
  isWithin,
  movesTo,
  type StuffTree,
  titleIn,
} from "./tree";
import type { ShownThing } from "./useThings";
import { setOpen, stuffActions } from "./useStuff";

/** What the menus of "Stuff" open. `into` is the folder or section something new goes
    in, or null when it goes where it belongs by itself. */
export type StuffDialog =
  | { kind: "folder"; into: string | null }
  | { kind: "rename"; id: string; title: string }
  | { kind: "place"; id: string; title: string }
  | { kind: "existing"; into: string | null }
  | {
      kind: "channel" | "list" | "website" | "product";
      into: string | null;
    };

export function StuffDialogs({
  dialog,
  tree,
  title,
  items,
  put,
  onClose,
}: {
  dialog: StuffDialog;
  tree: StuffTree<ShownThing>;
  /** What the company calls Stuff. */
  title: string;
  items: SidebarItem[];
  /** Puts something last in a folder or section, or at the top. */
  put: (id: string, into: string | null, ready?: Promise<unknown>) => void;
  onClose: () => void;
}) {
  const changeSidebar = useBolsterHqStore((s) => s.changeSidebar);
  const createChannel = useBolsterHqStore((s) => s.createChannel);
  const channels = useMyChannels();
  const activeChannelId = useBolsterHqStore((s) => s.activeChannelId);
  switch (dialog.kind) {
    case "folder":
      return (
        <NameDialog
          title="New folder"
          around={folderAround(tree, dialog.into)}
          onClose={onClose}
          onName={(name) => void addFolder(tree, name, dialog.into)}
        />
      );
    case "rename":
      return (
        <NameDialog
          title="Rename folder"
          name={dialog.title}
          around={folderAround(tree, dialog.id)}
          onClose={onClose}
          onName={(name) => void stuffActions.rename(dialog.id, name)}
        />
      );
    case "place":
      return (
        <PlaceDialog
          id={dialog.id}
          name={dialog.title}
          title={title}
          tree={tree}
          onPlace={(into) => put(dialog.id, into)}
          onClose={onClose}
        />
      );
    case "existing":
      return (
        <ExistingDialog
          tree={tree}
          into={dialog.into}
          title={title}
          onAdd={(id) => put(id, dialog.into)}
          onClose={onClose}
        />
      );
    case "channel":
      return (
        <ChannelDialog
          onClose={onClose}
          onCreate={(name, isPrivate) => {
            const id = createChannel(name, isPrivate);
            if (id && dialog.into)
              put(`channel:${id}`, dialog.into, sendChanges());
          }}
        />
      );
    case "list":
      return (
        <ListDialog
          channelId={
            channels.find((c) => c.id === activeChannelId)?.id ??
            channels[0]?.id ??
            ""
          }
          channels={channels}
          onClose={onClose}
          onAdded={(list) => {
            onClose();
            // It has no section of its own here, so it always gets a place.
            put(`list:${list.id}`, dialog.into);
            useBolsterHqStore
              .getState()
              .openChannel(list.channelId, `list:${list.id}`);
          }}
        />
      );
    case "website":
      return (
        <AddLinkDialog
          onClose={onClose}
          onAdd={(app) => {
            const item = newLink(app, items);
            changeSidebar([{ item, patch: {} }]);
            if (dialog.into) put(`link:${item.id}`, dialog.into);
          }}
        />
      );
    case "product":
      return (
        <AddProductDialog
          onClose={onClose}
          // A new one is not listed under Products until it has a product manager.
          onAdded={(id) => put(`product:${id}`, dialog.into)}
        />
      );
  }
}

/** Makes a folder, last in what it goes in. Gives its id, or null when it could not be
    made. In Files and in its folders it is one of Files too, so that files can be in it as
    they are in the one around it. */
async function addFolder(tree: StuffTree, title: string, into: string | null) {
  const folder = filesFolder(tree.files, into);
  if (!folder && into !== FILES) {
    const [{ position }] = movesTo(tree, ["new"], into).slice(-1);
    return stuffActions.addFolder(title, { parentId: into, position });
  }
  try {
    const made = await fileActions.create({
      kind: "folder",
      title,
      parentId: folder?.id ?? null,
    });
    if (into) setOpen(into, true);
    return fileThingId(made);
  } catch (err) {
    tellProblem(err);
    return null;
  }
}

function NameDialog({
  title,
  around,
  name: before = "",
  onName,
  onClose,
}: {
  title: string;
  /** The folder of Files that the folder is in, which decides who sees its name. */
  around?: HqFile;
  name?: string;
  onName: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(before);
  const save = () => {
    if (!name.trim()) return;
    onClose();
    if (name.trim() !== before) onName(name.trim());
  };
  return (
    <HqDialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="b-btn b-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="b-btn b-btn-bolster"
            disabled={!name.trim()}
            onClick={save}
          >
            Save
          </button>
        </>
      }
    >
      <Labelled
        label="Name"
        help={
          around
            ? `Whoever can open “${titleOf(around)}” sees it.`
            : "Everyone in the company sees it."
        }
      >
        <input
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          onFocus={(e) => e.target.select()}
          className={INPUT_CLASS}
        />
      </Labelled>
    </HqDialog>
  );
}

function ChannelDialog({
  onCreate,
  onClose,
}: {
  onCreate: (name: string, isPrivate: boolean) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const create = () => {
    if (!name.trim()) return;
    onClose();
    onCreate(name, isPrivate);
  };
  return (
    <HqDialog
      title="New channel"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="b-btn b-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="b-btn b-btn-bolster"
            disabled={!name.trim()}
            onClick={create}
          >
            Create
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Labelled label="Name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && create()}
            placeholder="new-channel-name"
            className={INPUT_CLASS}
          />
        </Labelled>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setPrivate(e.target.checked)}
          />
          Private, only for people I add
        </label>
      </div>
    </HqDialog>
  );
}

const LINE =
  "w-full flex items-center gap-2 px-2.5 min-h-9 rounded-(--b-radius-control) text-sm text-left b-hover-btn";

/** More would be slow to draw, and nobody reads that far. */
const MOST = 60;
/** Folders are read as a tree, so more of them make sense at once. Only those of Files
    count, which can be thousands and come before the ones that were made here. */
const MOST_FOLDERS = 200;

function TooMany({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <p className="px-2.5 py-2 text-xs" style={{ color: "var(--b-pitch-500)" }}>
      {count} more. Search to find them.
    </p>
  );
}

/** Chooses a folder. One click puts it there, because it can be undone the same way. */
function PlaceDialog({
  id,
  name,
  title,
  tree,
  onPlace,
  onClose,
}: {
  id: string;
  name: string;
  title: string;
  tree: StuffTree;
  onPlace: (into: string | null) => void;
  onClose: () => void;
}) {
  const [folder, setFolder] = useState("");
  const [search, setSearch] = useState("");
  const now = tree.parentOf.get(id);
  const wanted = search.trim().toLowerCase();
  // Files go to folders of Files with "Move to", which asks who can open them there.
  const all = containers(tree).filter(
    (c) =>
      !isWithin(tree, c.id, id) &&
      !(isFileId(id) && isFileId(c.id)) &&
      c.title.toLowerCase().includes(wanted),
  );
  const ofFiles = all.filter((c) => isFileId(c.id));
  const tooMany = new Set(ofFiles.slice(MOST_FOLDERS));
  const place = (into: string | null) => {
    onClose();
    onPlace(into);
  };
  const addAndPlace = async () => {
    if (!folder.trim()) return;
    onClose();
    const made = await addFolder(tree, folder.trim(), null);
    if (made) onPlace(made);
  };
  const line = (
    into: string | null,
    { title: label, depth, path }: Omit<Container, "id">,
  ) => (
    <button
      key={into ?? "top"}
      type="button"
      disabled={now === into}
      onClick={() => place(into)}
      className={`${LINE} disabled:opacity-45`}
      style={{ paddingLeft: 10 + (wanted ? 0 : depth * 18) }}
    >
      <FaIcon
        name={into && !isSection(into) ? "folder" : "layers"}
        className="w-4 h-4 shrink-0"
      />
      <span className="truncate">{label}</span>
      {filesFolder(tree.files, into)?.everyone === null && (
        <FaIcon
          name="lock"
          className="w-3 h-3 shrink-0"
          style={{ color: "var(--b-pitch-500)" }}
        />
      )}
      <span
        className="ml-auto text-xs truncate max-w-1/2"
        style={{ color: "var(--b-pitch-500)" }}
      >
        {/* For a file the folders of Files are left out, so what is in one of those
            would be under nothing. */}
        {now === into ? "It is here now" : (wanted || isFileId(id)) && path}
      </span>
    </button>
  );
  return (
    <HqDialog title={`Put “${name}” in a folder`} onClose={onClose}>
      <p className="text-sm mb-2" style={{ color: "var(--b-pitch-600)" }}>
        It moves for everyone. Who can open it stays the same, and in a private
        folder only those who can open that see it there.
      </p>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search folders"
        aria-label="Search folders"
        className={INPUT_CLASS}
      />
      <div className="mt-2 h-72 overflow-y-auto b-scroll">
        {!wanted && line(null, { title, depth: 0, path: "" })}
        {all
          .filter((c) => !tooMany.has(c))
          .map((c) => line(c.id, { ...c, depth: c.depth + 1 }))}
        {all.length === 0 && wanted && (
          <p
            className="py-10 text-center text-sm"
            style={{ color: "var(--b-pitch-500)" }}
          >
            No folder has that name.
          </p>
        )}
        <TooMany count={tooMany.size} />
      </div>
      <div className="flex gap-2 pt-3">
        <input
          value={folder}
          maxLength={60}
          onChange={(e) => setFolder(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void addAndPlace()}
          placeholder="New folder"
          aria-label="Name of a new folder"
          className={INPUT_CLASS}
        />
        <button
          type="button"
          className="b-btn b-btn-secondary shrink-0"
          disabled={!folder.trim()}
          onClick={() => void addAndPlace()}
        >
          Create and put it there
        </button>
      </div>
    </HqDialog>
  );
}

/** Everything HQ has that is not in this folder yet. Stays open to add several. */
function ExistingDialog({
  tree,
  into,
  title,
  onAdd,
  onClose,
}: {
  tree: StuffTree<ShownThing>;
  into: string | null;
  title: string;
  onAdd: (id: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const { files } = tree;
  const folder = filesFolder(files, into);
  const wanted = search.trim().toLowerCase();
  const itself = into ? allAround(tree, into).add(into) : new Set<string>();
  const all = [
    ...[...tree.things.values()].filter((t) => !isSection(t.id) && !t.hidden),
    ...Object.values(files)
      .filter(
        (f) =>
          isListed(files, f) &&
          // To a folder of Files they really move, so only those that can.
          (!folder ||
            (f.parentId !== folder.id && canMoveTo(files, [f], folder.id))),
      )
      .map((f) => ({
        id: fileThingId(f),
        title: titleOf(f),
        kind: f.kind === "folder" ? "Folder in Files" : "File",
        icon: <FileIcon file={f} className="w-4 h-4" />,
      })),
  ].filter(
    (t) =>
      tree.parentOf.get(t.id) !== into &&
      // What this folder is in cannot go into it.
      !itself.has(t.id) &&
      // A file in a folder of Files is in Files already.
      (!isHome(tree, t.id, into) || tree.places.has(t.id)) &&
      t.title.toLowerCase().includes(wanted),
  );
  const name = into ? titleIn(tree, into) : title;
  return (
    <HqDialog
      title={`Add to “${name}”`}
      onClose={onClose}
      footer={
        <button type="button" className="b-btn b-btn-bolster" onClick={onClose}>
          Done
        </button>
      }
    >
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search channels, files, lists and more"
        aria-label="Search"
        className={INPUT_CLASS}
      />
      <div className="mt-2 h-72 overflow-y-auto b-scroll">
        {all.slice(0, MOST).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onAdd(t.id)}
            className={LINE}
          >
            {t.icon}
            <span className="truncate">{t.title}</span>
            <span
              className="ml-auto text-xs shrink-0"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {t.kind}
            </span>
          </button>
        ))}
        {all.length === 0 && (
          <p
            className="py-10 text-center text-sm"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {wanted ? "Nothing has that name." : "Everything is here already."}
          </p>
        )}
        <TooMany count={all.length - MOST} />
      </div>
    </HqDialog>
  );
}
