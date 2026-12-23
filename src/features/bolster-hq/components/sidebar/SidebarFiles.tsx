import { useMemo, useState } from "react";
import { buildFileTree, type FileTreeNode } from "../../lib/fileTree";
import {
  getAuthorizedBrainRepoIds,
  useBolsterHqStore,
} from "../../store/useBolsterHqStore";
import { FaIcon } from "../FaIcon";
import { SidebarSection } from "./SidebarSection";

const INDENT_PX = 14;

/* The company brain as a page tree, so documents are one click away instead of
   inside Settings. Only pages from brain repositories the person may read are
   listed. Closed by default because the tree grows with the company. */
export function SidebarFiles({ title }: { title: string }) {
  const brainDocs = useBolsterHqStore((s) => s.brainDocs);
  const connectedRepos = useBolsterHqStore((s) => s.connectedRepos);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const openFile = useBolsterHqStore((s) => s.openFile);

  const tree = useMemo(() => {
    const allowed = getAuthorizedBrainRepoIds({
      connectedRepos,
      currentUserId,
    });
    return buildFileTree(
      Object.values(brainDocs).filter((d) => allowed.includes(d.repoId)),
    );
  }, [brainDocs, connectedRepos, currentUserId]);

  return (
    <SidebarSection
      id="files"
      title={title}
      defaultOpen={false}
      action={
        <button
          type="button"
          onClick={() => openFile(null)}
          className="p-0.5 rounded-(--b-radius) b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
          title="New page"
          aria-label="New page"
        >
          <FaIcon name="plus" className="w-4 h-4" />
        </button>
      }
    >
      {tree.length === 0 ? (
        <div
          className="px-2.5 py-1.5 text-xs"
          style={{ color: "var(--b-pitch-500)" }}
        >
          No pages yet
        </div>
      ) : (
        tree.map((node) => <TreeRow key={node.id} node={node} depth={0} />)
      )}
    </SidebarSection>
  );
}

function TreeRow({ node, depth }: { node: FileTreeNode; depth: number }) {
  const [open, setOpen] = useState(false);
  const activePath = useBolsterHqStore((s) =>
    s.view === "file" ? s.activeFilePath : null,
  );
  const openFile = useBolsterHqStore((s) => s.openFile);
  const isFolder = node.kind === "folder";
  const active = !isFolder && activePath === node.id;

  return (
    <>
      <button
        type="button"
        onClick={() => (isFolder ? setOpen((v) => !v) : openFile(node.id))}
        aria-expanded={isFolder ? open : undefined}
        aria-current={active ? "page" : undefined}
        className="w-full flex items-center gap-2 pr-2.5 py-1.5 rounded-(--b-radius) text-sm leading-5 text-left transition b-hover-btn"
        style={{
          paddingLeft: 10 + depth * INDENT_PX,
          background: active ? "var(--b-nav-active-bg)" : undefined,
          color: active ? "var(--b-nav-active-fg)" : "var(--b-pitch)",
        }}
      >
        <FaIcon
          name={
            isFolder ? "chevronDown" : node.doc.restricted ? "lock" : "fileText"
          }
          className={`shrink-0 ${isFolder ? `w-3 h-3 mx-0.5 transition-transform ${open ? "" : "-rotate-90"}` : "w-4 h-4"}`}
        />
        <span className="truncate">
          {isFolder ? node.name : node.doc.title}
        </span>
      </button>
      {isFolder &&
        open &&
        node.children.map((child) => (
          <TreeRow key={child.id} node={child} depth={depth + 1} />
        ))}
    </>
  );
}
