import {
  useSidebarItems,
  useStuffItem,
} from "../components/sidebar/WorkspaceSidebar";
import { FileIcon } from "../files/FileIcon";
import type { AlsoItem } from "../files/drive/AlsoItems";
import { KIND_LOOKS } from "../files/kinds";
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
  // Not around a file that is open, which would be drawn again with every message. But
  // around all lists, also the one at the top that has nothing else in it: with another
  // component there, going into a folder and back made a new list, and whoever uses the
  // keyboard was no longer in it.
  if (hidden || (id && file?.kind !== "folder")) return <FilesView />;
  return <ListWithStuff folder={file} />;
}

function ListWithStuff({ folder }: { folder?: HqFile }) {
  const items = useSidebarItems().filter((i) => !ABOVE_STUFF.includes(i.id));
  const { tree } = useStuffTree(items);
  const also = folder ? putIn(tree, folder) : [];
  return <FilesView also={also.map(asAlso)} />;
}

/** A line of the folder's list for anything put there in Stuff: products, channels,
    pages, websites, and files that are kept in another folder. They used to be small
    buttons above the list. */
function asAlso({ id, thing, file }: Entry<ShownThing>): AlsoItem {
  if (file)
    return {
      id,
      title: titleOf(file),
      kind: KIND_LOOKS[file.kind].name,
      icon: <FileIcon file={file} className="w-4 h-4" />,
      unread: 0,
      open: () => useBolsterHqStore.getState().openFile(file.id),
    };
  return {
    id,
    title: thing?.title ?? "",
    kind: thing?.kind ?? "Item",
    icon: thing?.icon,
    unread: thing?.unread ?? 0,
    open: thing?.open,
  };
}
