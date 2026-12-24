import { useState } from "react";
import { AddLinkDialog } from "../apps/AddLinkDialog";
import { newLink } from "../apps/newLink";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { useMyChannels } from "../components/sidebar/SidebarChannels";
import { FileIcon } from "../files/FileIcon";
import { isListed } from "../files/drive/tree";
import { titleOf } from "../files/types";
import { useFiles } from "../files/useFiles";
import { AddProductDialog } from "../products/AddProductDialog";
import { sendChanges, useBolsterHqStore } from "../store/useBolsterHqStore";
import type { SidebarItem } from "../types";
import { INPUT_CLASS, Labelled } from "../workflows/fields";
import { ListDialog } from "../workflows/ListDialog";
import {
  containers,
  fileThingId,
  holds,
  isHome,
  isWithin,
  movesTo,
  type StuffTree,
} from "./tree";
import type { ShownThing } from "./useThings";
import { stuffActions } from "./useStuff";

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
          onClose={onClose}
          onName={(name) => void addFolder(tree, name, dialog.into)}
        />
      );
    case "rename":
      return (
        <NameDialog
          title="Rename folder"
          name={dialog.title}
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

/** Makes a folder, last in what it goes in. Gives its id. */
const addFolder = (tree: StuffTree, title: string, into: string | null) => {
  const [{ position }] = movesTo(tree, ["new"], into).slice(-1);
  return stuffActions.addFolder(title, { parentId: into, position });
};

function NameDialog({
  title,
  name: before = "",
  onName,
  onClose,
}: {
  title: string;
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
      <Labelled label="Name" help="Everyone in the company sees it.">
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
  const now = tree.parentOf.get(id);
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
  const line = (into: string | null, label: string, depth: number) => (
    <button
      key={into ?? "top"}
      type="button"
      disabled={now === into}
      onClick={() => place(into)}
      className={`${LINE} disabled:opacity-45`}
      style={{ paddingLeft: 10 + depth * 18 }}
    >
      <FaIcon name={into ? "folder" : "layers"} className="w-4 h-4 shrink-0" />
      <span className="truncate">{label}</span>
      {now === into && (
        <span className="ml-auto text-xs shrink-0">It is here now</span>
      )}
    </button>
  );
  return (
    <HqDialog title={`Put “${name}” in a folder`} onClose={onClose}>
      <p className="text-sm mb-2" style={{ color: "var(--b-pitch-600)" }}>
        It moves for everyone. Who can open it stays the same.
      </p>
      <div className="max-h-72 overflow-y-auto b-scroll">
        {line(null, title, 0)}
        {containers(tree)
          .filter((c) => !isWithin(tree, c.id, id))
          .map((c) => line(c.id, c.title, c.depth + 1))}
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

/** More would be slow to draw, and nobody reads that far. */
const MOST = 60;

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
  const files = useFiles((s) => s.files);
  const wanted = search.trim().toLowerCase();
  const all = [
    ...[...tree.things.values()].filter((t) => !holds(t.id) && !t.hidden),
    ...Object.values(files)
      .filter((f) => isListed(files, f))
      .map((f) => ({
        id: fileThingId(f),
        title: titleOf(f),
        kind: f.kind === "folder" ? "Folder in Files" : "File",
        icon: <FileIcon file={f} className="w-4 h-4" />,
      })),
  ].filter(
    (t) =>
      tree.parentOf.get(t.id) !== into &&
      // A file in a folder of Files is in Files already.
      (!isHome(tree, t.id, into) || tree.places.has(t.id)) &&
      t.title.toLowerCase().includes(wanted),
  );
  const name = into
    ? (containers(tree).find((c) => c.id === into)?.title ?? "")
    : title;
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
        {all.length > MOST && (
          <p
            className="px-2.5 py-2 text-xs"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {all.length - MOST} more. Search to find them.
          </p>
        )}
      </div>
    </HqDialog>
  );
}
