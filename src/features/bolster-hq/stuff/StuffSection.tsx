import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaIcon } from "../components/FaIcon";
import { SidebarSection } from "../components/sidebar/SidebarSection";
import { hasFileServer } from "../files/api";
import { FilesLayer } from "../files/drive/FilesLayer";
import { moveFiles } from "../files/drive/moves";
import { SidebarInbox } from "../files/later";
import { DropMenu } from "../files/ui/Menu";
import { useMay } from "../lib/permissions";
import type { SidebarItem } from "../types";
import { type StuffDialog, StuffDialogs } from "./dialogs";
import { addEntries } from "./menus";
import { StuffTree } from "./StuffTree";
import { fileOf, filesFolder, isHome, movesTo } from "./tree";
import { setOpen, stuffActions } from "./useStuff";
import { useStuffTree } from "./useStuffTree";

/**
 * "Stuff": channels, products, files, pages, websites and lists in one tree, where every
 * folder holds all of them. It takes the place of their own sections, unless the company
 * turned it off under "Edit sidebar". Direct messages and stars are each person's own and
 * stay outside.
 *
 * Everyone sees the same folders. Changing them needs the "sidebar" permission, and
 * opens nothing for anyone: what someone may not see is not there for them.
 *
 * @param items the sidebar without what stays above this
 */
export function StuffSection({
  title,
  items,
}: {
  title: string;
  items: SidebarItem[];
}) {
  const mayArrange = useMay("sidebar");
  const mayAddProducts = useMay("admin");
  const [dialog, setDialog] = useState<StuffDialog | null>(null);
  const { tree, settled } = useStuffTree(items);
  /** For what happens later than it was drawn, such as an upload that is done. */
  const latest = useRef(tree);
  latest.current = tree;

  const put = useCallback(
    (id: string, into: string | null, ready?: Promise<unknown>) => {
      const tree = latest.current;
      if (into) setOpen(into, true);
      // Between folders of Files a file really moves, as when it is dragged there.
      const file = fileOf(tree.files, id);
      const folder = filesFolder(tree.files, into);
      if (file && folder) {
        const leave = () => stuffActions.takeOut(id);
        const isHere = tree.places.has(id);
        void moveFiles(
          [file],
          folder.id,
          undefined,
          isHere ? leave : undefined,
        );
        return;
      }
      // Where it belongs it needs no place, which would keep it from its own order.
      if (into && isHome(tree, id, into)) {
        if (tree.places.has(id)) void stuffActions.remove(id);
      } else void stuffActions.put(movesTo(tree, [id], into), ready);
    },
    [],
  );
  const menu = {
    tree,
    title,
    mayArrange,
    mayAddProducts,
    openDialog: setDialog,
    put,
  };
  const root = document.querySelector(".bolster-hq-root");

  return (
    <>
      <SidebarSection
        id="stuff"
        title={title}
        action={
          <span className="flex items-center gap-2.5">
            {hasFileServer() && <SidebarInbox inSidebar />}
            <DropMenu entries={addEntries(null, menu)} align="start">
              <button
                type="button"
                className="b-icon-btn b-icon-btn-sm b-hover-btn"
                style={{ color: "var(--b-pitch-600)" }}
                title="Add"
                aria-label={`Add to ${title}`}
              >
                <FaIcon name="plus" className="w-4 h-4" />
              </button>
            </DropMenu>
          </span>
        }
      >
        {settled && <StuffTree {...menu} />}
      </SidebarSection>
      <FilesLayer />
      {root &&
        dialog &&
        createPortal(
          <StuffDialogs
            dialog={dialog}
            tree={tree}
            title={title}
            items={items}
            put={put}
            onClose={() => setDialog(null)}
          />,
          root,
        )}
    </>
  );
}
