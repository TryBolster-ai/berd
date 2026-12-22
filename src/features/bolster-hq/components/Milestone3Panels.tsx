import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  type ArtifactRepoRecord,
  addArtifactCommentApi,
  createArtifactRepoApi,
  fetchArtifactRepos,
  fetchGitWorktrees,
  type GitWorktreeEntry,
  toggleArtifactCommentResolvedApi,
  updateArtifactRepoApi,
} from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

// =============================================================================
// 1. AD-HOC GIT-BACKED ARTIFACT & DASHBOARD REPOS + COLLABORATIVE COMMENTS
// =============================================================================
export function ArtifactReposLivePanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const [artifacts, setArtifacts] = useState<ArtifactRepoRecord[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [editingCode, setEditingCode] = useState(false);
  const [codeDraft, setCodeDraft] = useState("");
  const [commitMsg, setCommitMsg] = useState("");
  const [commentDraft, setCommentDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const list = await fetchArtifactRepos(controlPlaneUrl);
    setArtifacts(list);
    if (list.length > 0) {
      setActiveId((prev) =>
        list.some((a) => a.id === prev) ? prev : list[0].id,
      );
    }
  }, [controlPlaneUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const active =
    artifacts.find((a) => a.id === activeId) ?? artifacts[0] ?? null;

  useEffect(() => {
    if (active) {
      setCodeDraft(active.codeHtml);
    }
  }, [active]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setBusy(true);
    const created = await createArtifactRepoApi(
      {
        name: newName.trim(),
        description: newDesc.trim(),
        kind: "dashboard",
      },
      controlPlaneUrl,
    );
    setBusy(false);
    if (created) {
      setNewName("");
      setNewDesc("");
      setActiveId(created.id);
      toast.success(`Initialized Git artifact repo ${created.slug}`);
      await refresh();
    } else {
      toast.error("Failed to create artifact repo");
    }
  };

  const handleSaveCommit = async () => {
    if (!active) return;
    setBusy(true);
    const updated = await updateArtifactRepoApi(
      active.id,
      {
        codeHtml: codeDraft,
        commitMessage: commitMsg.trim() || `update(${active.slug}): edit code`,
      },
      controlPlaneUrl,
    );
    setBusy(false);
    if (updated) {
      setCommitMsg("");
      setEditingCode(false);
      toast.success(
        `Committed to ${updated.slug} (${updated.commits[0]?.hash ?? "HEAD"})`,
      );
      await refresh();
    }
  };

  const handleAddComment = async () => {
    if (!active || !commentDraft.trim()) return;
    const cmt = await addArtifactCommentApi(
      active.id,
      commentDraft.trim(),
      controlPlaneUrl,
    );
    if (cmt) {
      setCommentDraft("");
      toast.success("Comment posted");
      await refresh();
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Create Ad-Hoc Git Artifact Repo */}
      <div className="b-card p-5 space-y-3">
        <div className="b-h text-sm">
          Ad-hoc Git artifact &amp; dashboard repositories
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New artifact / dashboard repo name (e.g., Q2 Unit Economics)…"
            className="b-input flex-1 min-w-[200px] px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Short description (optional)"
            className="b-input flex-1 min-w-[180px] px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={busy || !newName.trim()}
            onClick={() => void handleCreate()}
            className="b-btn b-btn-bolster"
          >
            Create Git repo
          </button>
        </div>

        {artifacts.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {artifacts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  setActiveId(a.id);
                  setEditingCode(false);
                }}
                className={`b-btn ${active?.id === a.id ? "b-btn-selected" : "b-btn-secondary"}`}
              >
                {a.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Live Sandboxed Preview + Git Commits + Collaborative Comments */}
      {active && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
          <div className="xl:col-span-2 b-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="b-h text-sm">{active.name}</div>
                <div
                  style={{
                    fontFamily: "var(--b-font-mono)",
                    color: "var(--b-pitch-500)",
                  }}
                >
                  {active.slug} · {active.commits.length} commit(s)
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingCode((v) => !v)}
                className="b-btn b-btn-secondary"
              >
                {editingCode ? "Live preview" : "Edit HTML & commit"}
              </button>
            </div>

            {editingCode ? (
              <div className="space-y-2">
                <textarea
                  rows={12}
                  value={codeDraft}
                  onChange={(e) => setCodeDraft(e.target.value)}
                  className="b-input w-full p-2.5 text-xs"
                  style={{ fontFamily: "var(--b-font-mono)" }}
                />
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={commitMsg}
                    onChange={(e) => setCommitMsg(e.target.value)}
                    placeholder="Commit message (e.g., feat: add retention metric)"
                    className="b-input flex-1 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveCommit()}
                    className="b-btn b-btn-bolster"
                  >
                    Commit &amp; render
                  </button>
                </div>
              </div>
            ) : (
              <iframe
                title={active.name}
                srcDoc={active.codeHtml}
                sandbox="allow-scripts"
                className="w-full h-64 rounded-(--b-radius)"
                style={{ border: "1px solid var(--b-pitch-200)" }}
              />
            )}

            {/* Git Commit History */}
            <div className="space-y-1 pt-1">
              <div className="b-eyebrow">Git history</div>
              {active.commits.slice(0, 5).map((c) => (
                <div key={c.hash} style={{ color: "var(--b-pitch-600)" }}>
                  <code style={{ fontFamily: "var(--b-font-mono)" }}>
                    {c.hash}
                  </code>{" "}
                  {c.message} — {c.author} ({c.date})
                </div>
              ))}
            </div>
          </div>

          {/* Collaborative Artifact Comments */}
          <div className="b-card p-5 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="b-h text-sm">
                Collaborative comments ({active.comments.length})
              </div>
              {active.comments.length === 0 ? (
                <p style={{ color: "var(--b-pitch-500)" }}>
                  Leave review notes or metric requests directly on this live
                  artifact.
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto b-scroll">
                  {active.comments.map((c) => (
                    <div
                      key={c.id}
                      className="p-2.5 rounded-(--b-radius) space-y-1"
                      style={{
                        background: "var(--b-cement-100)",
                        border: "1px solid var(--b-pitch-200)",
                        opacity: c.resolved ? 0.6 : 1,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {c.authorName}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await toggleArtifactCommentResolvedApi(
                              c.id,
                              !c.resolved,
                              controlPlaneUrl,
                            );
                            await refresh();
                          }}
                          className="b-btn b-btn-ghost px-1.5 py-0.5"
                        >
                          {c.resolved ? "Reopen" : "Resolve"}
                        </button>
                      </div>
                      <p style={{ color: "var(--b-pitch-600)" }}>{c.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleAddComment();
                }}
                placeholder="Add a comment…"
                className="b-input flex-1 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={!commentDraft.trim()}
                onClick={() => void handleAddComment()}
                className="b-btn b-btn-primary"
              >
                Post
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// 2. MULTI-REPO GIT WORKTREES INSPECTOR
// =============================================================================
export function GitWorktreesLivePanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const [worktrees, setWorktrees] = useState<GitWorktreeEntry[]>([]);

  const load = useCallback(async () => {
    setWorktrees(await fetchGitWorktrees(controlPlaneUrl));
  }, [controlPlaneUrl]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="b-card p-5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="b-h text-sm">
            Active Git worktrees ({worktrees.length})
          </div>
          <div style={{ color: "var(--b-pitch-500)" }}>
            Isolated branches for parallel @coder, @security, and @designer
            runs.
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="b-btn b-btn-ghost"
        >
          Refresh
        </button>
      </div>
      {worktrees.map((w) => (
        <div
          key={w.path}
          className="p-2.5 rounded-(--b-radius) flex flex-wrap items-center justify-between gap-2"
          style={{
            background: "var(--b-cement-100)",
            border: "1px solid var(--b-pitch-200)",
          }}
        >
          <span
            className="truncate"
            style={{
              fontFamily: "var(--b-font-mono)",
              color: "var(--b-pitch)",
            }}
          >
            {w.path}
          </span>
          <span
            style={{
              fontFamily: "var(--b-font-mono)",
              color: "var(--b-blueprint)",
            }}
          >
            {w.branch || "detached"} {w.head ? `· ${w.head}` : ""}
          </span>
        </div>
      ))}
    </div>
  );
}
