import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaIcon } from "../components/FaIcon";
import { SidebarSection } from "../components/sidebar/SidebarSection";
import { hasFileServer } from "../files/api";
import { FilesLayer } from "../files/drive/FilesLayer";
import { SidebarInbox } from "../files/later";
import { DropMenu } from "../files/ui/Menu";
import { useMay } from "../lib/permissions";
import type { SidebarItem } from "../types";
import { type StuffDialog, StuffDialogs } from "./dialogs";
import { addEntries } from "./menus";
import { StuffTree } from "./StuffTree";
import { moveTo } from "./moveTo";
import { useStuffTree } from "./useStuffTree";

/**
 * "Stuff": one tree of folders with everything in them: channels, products, files, apps,
 * websites and lists, side by side, as if they were all files. It takes the place of their
 * own sections, unless the company turned it off under "Edit sidebar". Direct messages and
 * stars are each person's own and stay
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
  const { tree, settled } = useStuffTree(items);
  /** For what happens later than it was drawn, such as an upload that is done. */
  const latest = useRef(tree);
  latest.current = tree;

  const put = useCallback(
    (id: string, into: string | null, ready?: Promise<unknown>) =>
      moveTo(latest.current, [id], into, { ready }),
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
