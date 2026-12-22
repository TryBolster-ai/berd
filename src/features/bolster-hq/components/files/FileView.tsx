import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { newPagePath } from "../../lib/fileTree";
import {
  getAuthorizedBrainRepoIds,
  useBolsterHqStore,
} from "../../store/useBolsterHqStore";
import type { BrainDoc } from "../../types";

/* Reads and writes one company brain page. Saving commits Markdown to the page's
   brain repository, so every edit has history and agents can search it. Pages
   save on request, not while typing: each save is a Git commit. */
export function FileView() {
  const path = useBolsterHqStore((s) => s.activeFilePath);
  const doc = useBolsterHqStore((s) => (path ? s.brainDocs[path] : undefined));
  const allowed = useBolsterHqStore((s) =>
    doc ? getAuthorizedBrainRepoIds(s).includes(doc.repoId) : true,
  );

  if (path && (!doc || !allowed)) {
    return (
      <div className="h-full grid place-items-center text-sm">
        This page is not available.
      </div>
    );
  }
  // Keyed by path so an unsaved draft never carries over to another page.
  return <PageEditor key={path ?? "new"} doc={doc} />;
}

function PageEditor({ doc }: { doc: BrainDoc | undefined }) {
  const rememberToBrain = useBolsterHqStore((s) => s.rememberToBrain);
  const openFile = useBolsterHqStore((s) => s.openFile);
  const switchView = useBolsterHqStore((s) => s.switchView);
  const [editing, setEditing] = useState(!doc);
  const [title, setTitle] = useState(doc?.title ?? "");
  const [body, setBody] = useState(doc?.summary ?? "");

  const startEditing = () => {
    setTitle(doc?.title ?? "");
    setBody(doc?.summary ?? "");
    setEditing(true);
  };

  const save = () => {
    const s = useBolsterHqStore.getState();
    // New pages go to the shared brain. Private brains hold restricted
    // material, so nothing lands there without being filed there on purpose.
    const readable = getAuthorizedBrainRepoIds(s);
    const repoId =
      doc?.repoId ??
      s.connectedRepos.find((r) => !r.private && readable.includes(r.id))?.id;
    if (!title.trim() || !repoId) return;
    const path = doc?.path ?? newPagePath(title, Object.keys(s.brainDocs));
    void rememberToBrain({
      repoId,
      path,
      title: title.trim(),
      folder: doc?.folder ?? "Pages",
      summary: body.trim(),
    });
    setEditing(false);
    openFile(path);
  };

  return (
    <div className="h-full overflow-y-auto b-scroll">
      <article className="max-w-3xl mx-auto px-6 py-8 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            {editing ? (
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Untitled"
                aria-label="Page title"
                className="b-h text-2xl w-full bg-transparent outline-none"
              />
            ) : (
              <h1 className="b-h text-2xl">{doc?.title}</h1>
            )}
            {doc && (
              <div
                className="text-xs mt-1"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {doc.updated} · {doc.acl}
              </div>
            )}
          </div>
          <div className="flex gap-2 shrink-0">
            {editing ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    doc ? setEditing(false) : switchView("canvas")
                  }
                  className="b-btn b-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={!title.trim()}
                  className="b-btn b-btn-bolster"
                >
                  Save
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={startEditing}
                className="b-btn b-btn-secondary"
              >
                Edit
              </button>
            )}
          </div>
        </div>

        {editing ? (
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write in Markdown"
            aria-label="Page content"
            className="b-input w-full min-h-[60vh] p-4 text-sm leading-relaxed"
          />
        ) : (
          <>
            <div className="b-markdown">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {doc?.summary ?? ""}
              </ReactMarkdown>
            </div>
            <PageList title="Decisions" items={doc?.decisions ?? []} />
            <PageList title="Actions" items={doc?.actions ?? []} />
          </>
        )}
      </article>
    </div>
  );
}

function PageList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section className="b-markdown">
      <h2>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}
