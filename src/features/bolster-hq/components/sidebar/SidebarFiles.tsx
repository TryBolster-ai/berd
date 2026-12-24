import { type ReactNode, useMemo, useState } from "react";
import { hasFileServer } from "../../files/api";
import { isOver, useDrag } from "../../files/drive/drag";
import { FilesLayer } from "../../files/drive/FilesLayer";
import { fileEntries } from "../../files/drive/fileEntries";
import { NewMenu } from "../../files/drive/NewMenu";
import { SidebarFile } from "../../files/drive/SidebarFile";
import { SidebarTree } from "../../files/drive/SidebarTree";
import { useHeldMenu } from "../../files/drive/touch";
import { isListed } from "../../files/drive/tree";
import { driveActions } from "../../files/drive/useDrive";
import { holdsFiles } from "../../files/kinds";
import { SidebarInbox } from "../../files/later";
import { useFiles } from "../../files/useFiles";
import { RightClickMenu } from "../../files/ui/Menu";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { FaIcon } from "../FaIcon";
import { NavRow } from "./NavRow";
import { SidebarSection } from "./SidebarSection";

const TOP = { parentId: null };

/* Files, one click away: this person's favourites, then everything the company has.
   Closed at first because it grows with the company. */
export function SidebarFiles({ title }: { title: string }) {
  return (
    <>
      <SidebarSection
        id="files"
        title={title}
        defaultOpen={false}
        action={
          hasFileServer() && (
            <span className="flex items-center gap-2.5">
              <SidebarInbox inSidebar />
              {/* The same as in the Drive, with a page first. It used to make a page at
                  once, and nothing else could be made from here. */}
              <NewMenu to={TOP} align="start">
                <button
                  type="button"
                  className="p-0.5 rounded-(--b-radius) b-hover-btn"
                  style={{ color: "var(--b-pitch-600)" }}
                  title="New"
                  aria-label="New file"
                >
                  <FaIcon name="plus" className="w-4 h-4" />
                </button>
              </NewMenu>
            </span>
          )
        }
      >
        <Contents />
      </SidebarSection>
      <FilesLayer />
    </>
  );
}

function Contents() {
  const none = useFiles((s) => s.loaded && Object.keys(s.files).length === 0);
  return (
    <FileLinesMenu>
      <AllFiles />
      <FavouriteFiles title={<Heading>Favourites</Heading>}>
        <Heading>Everything</Heading>
      </FavouriteFiles>
      <SidebarTree />
      {none && (
        <p
          className="px-2.5 py-1.5 text-xs"
          style={{ color: "var(--b-pitch-500)" }}
        >
          No files yet
        </p>
      )}
    </FileLinesMenu>
  );
}

const Heading = ({ children }: { children: ReactNode }) => (
  <h3 className="b-eyebrow px-2.5 pt-2 pb-1">{children}</h3>
);

/** The menu of files on a right click, for whatever lines of files are in it. */
function FileLinesMenu({ children }: { children: ReactNode }) {
  const files = useFiles((s) => s.files);
  /** The file that was right-clicked. */
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const held = useHeldMenu();
  const aim = (e: React.MouseEvent) => {
    const line = (e.target as Element).closest<HTMLElement>("[data-file-id]");
    setMenuFor(line?.dataset.fileId ?? null);
    if (!line) e.preventDefault();
  };
  const chosen = menuFor ? files[menuFor] : undefined;
  return (
    <RightClickMenu
      entries={
        chosen ? fileEntries([chosen], { addInside: holdsFiles(chosen) }) : []
      }
      onOpen={held.onOpen}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the menu is also behind a button on each line */}
      <div
        {...held.handlers}
        // An iPhone says nothing more before the menu opens.
        onPointerDown={(e) => {
          if (e.pointerType === "touch") aim(e);
        }}
        onContextMenu={aim}
      >
        {children}
      </div>
    </RightClickMenu>
  );
}

/** The files this person starred, if any. `children` follows only then. */
function FavouriteFiles({
  title,
  children,
}: {
  title?: ReactNode;
  children?: ReactNode;
}) {
  const favourites = useFavourites();
  if (favourites.length === 0) return null;
  return (
    <>
      <section aria-label="Favourites" className="pb-1">
        {title}
        {favourites.map((f) => (
          <SidebarFile key={f.id} file={f} />
        ))}
      </section>
      {children}
    </>
  );
}

function useFavourites() {
  const files = useFiles((s) => s.files);
  return useMemo(
    () =>
      Object.values(files)
        .filter((f) => f.starredAt && isListed(files, f))
        // In the order they were starred, so none moves when another is added.
        .sort((a, b) => (a.starredAt ?? "").localeCompare(b.starredAt ?? "")),
    [files],
  );
}

/** With "Stuff" on, someone's stars are a section of their own, because that one is the
    company's. */
export function SidebarFavourites() {
  if (useFavourites().length === 0) return null;
  return (
    <SidebarSection id="favourites" title="Favourites">
      <FileLinesMenu>
        <FavouriteFiles />
      </FileLinesMenu>
    </SidebarSection>
  );
}

/** Opens the Drive. Files dropped on it go to the top. */
function AllFiles() {
  const active = useBolsterHqStore(
    (s) => s.view === "file" && s.activeFileId === null,
  );
  const over = useDrag((s) => isOver(s.over, null));
  return (
    <div
      data-drop-into=""
      className="rounded-(--b-radius)"
      style={{
        boxShadow: over ? "inset 0 0 0 1.5px var(--b-focus)" : undefined,
      }}
    >
      <NavRow
        icon={<FaIcon name="layers" className="w-4 h-4 shrink-0" />}
        label="All files"
        active={active}
        onClick={() => driveActions.show("all")}
      />
    </div>
  );
}
