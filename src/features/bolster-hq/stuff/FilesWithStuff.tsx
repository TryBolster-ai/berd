import {
  useSidebarItems,
  useStuffItem,
} from "../components/sidebar/WorkspaceSidebar";
import { UnreadCount } from "../components/sidebar/SidebarChannels";
import { FileIcon } from "../files/FileIcon";
import { FilesView } from "../files/later";
import { type HqFile, titleOf } from "../files/types";
import { useFiles } from "../files/useFiles";
import { ABOVE_STUFF } from "../lib/sidebarLayout";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { type Entry, putIn } from "./tree";
import type { ShownThing } from "./useThings";
import { useStuffTree } from "./useStuffTree";

/** Files. While "Stuff" is on, an open folder also has what people put in it there: it
    said that it was empty when the sidebar showed the channel of finance in it. */
export function FilesWithStuff() {
  const id = useBolsterHqStore((s) => s.activeFileId);
  const file = useFiles((s) => (id ? s.files[id] : undefined));
  const { hidden } = useStuffItem();
  // Not around a file that is open, which would be drawn again with every message.
  return file?.kind === "folder" && !hidden ? (
    <FolderWithStuff folder={file} />
  ) : (
    <FilesView />
  );
}

function FolderWithStuff({ folder }: { folder: HqFile }) {
  const items = useSidebarItems().filter((i) => !ABOVE_STUFF.includes(i.id));
  const { tree } = useStuffTree(items);
  const also = putIn(tree, folder);
  return <FilesView also={also.length ? <Also entries={also} /> : undefined} />;
}

function Also({ entries }: { entries: Entry<ShownThing>[] }) {
  return (
    <ul
      aria-label="Also in this folder"
      className="flex flex-wrap gap-2 max-h-28 overflow-y-auto b-scroll"
    >
      {entries.map(({ id, thing, file }) => (
        <li key={id} className="min-w-0 max-w-full">
          <button
            type="button"
            title={thing?.kind ?? "File"}
            onClick={
              file
                ? () => useBolsterHqStore.getState().openFile(file.id)
                : thing?.open
            }
            className="b-btn b-btn-secondary max-w-64"
          >
            {file ? (
              <FileIcon file={file} className="w-4 h-4 shrink-0" />
            ) : (
              thing?.icon
            )}
            <span className="truncate leading-normal">
              {file ? titleOf(file) : thing?.title}
            </span>
            <UnreadCount count={thing?.unread ?? 0} />
          </button>
        </li>
      ))}
    </ul>
  );
}
