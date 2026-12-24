import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaIcon } from "../components/FaIcon";
import { SidebarSection } from "../components/sidebar/SidebarSection";
import { hasFileServer } from "../files/api";
import { FilesLayer } from "../files/drive/FilesLayer";
import { SidebarInbox } from "../files/later";
import { DropMenu } from "../files/ui/Menu";
import { useFiles } from "../files/useFiles";
import { useMay } from "../lib/permissions";
import type { SidebarItem } from "../types";
import { type StuffDialog, StuffDialogs } from "./dialogs";
import { addEntries } from "./menus";
import { StuffTree } from "./StuffTree";
import { isHome, movesTo, stuffTree } from "./tree";
import { setOpen, stuffActions, useStuff } from "./useStuff";
import { useThings } from "./useThings";

/**
 * "Stuff": channels, products, files, pages, websites and lists in one tree with
 * folders, for the company that turned it on under "Edit sidebar". It takes the place
 * of their own sections. Direct messages and stars are each person's own and stay
 * outside.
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
  const things = useThings(items);
  const { places, settled } = useStuff();
  const files = useFiles((s) => s.files);
  const tree = stuffTree(things, places, files);
  /** For what happens later than it was drawn, such as an upload that is done. */
  const latest = useRef(tree);
  latest.current = tree;

  const put = useCallback(
    (id: string, into: string | null, ready?: Promise<unknown>) => {
      const tree = latest.current;
      if (into) setOpen(into, true);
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
                className="p-0.5 rounded-(--b-radius) b-hover-btn"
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
