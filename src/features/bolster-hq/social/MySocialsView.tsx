import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { openWorkspaceTab } from "../browser/useWorkspaceBrowser";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { useGovernanceStore } from "../store/useGovernanceStore";
import { Badge, Btn, Input, Switch, Textarea } from "../ui";
import { PlatformTile } from "./parts";
import {
  PLATFORM_BY_ID,
  SOCIAL_PLATFORMS,
  type SocialHub,
  type SocialPlatformId,
  type SocialPost,
  type SocialPrivateProfile,
} from "./types";
import { socialApi, useSocial } from "./useSocial";

type QueueTab = "todo" | "posted";

/**
 * Release 1010 Floating Master-Detail employee social cockpit (`My socials`).
 *
 * Left floating card: scheduled posts & Golden-Hour replies queue + quiet private Accounts/Voice footer.
 * Right floating card: spacious live native preview + 1-click inline Bolton private co-browse stage.
 */
export function MySocialsView({
  hub,
  profile,
}: {
  hub: SocialHub;
  profile: SocialPrivateProfile | null;
}) {
  const currentUserId = useBolsterHqStore((s) => s.currentUserId) || "sarah";
  const currentPerson = useBolsterHqStore((s) =>
    s.people.find((p) => p.id === currentUserId),
  );
  const activePostId = useSocial((s) => s.activePostId);
  const setActivePostId = useSocial((s) => s.setActivePostId);
  const coBrowsePostId = useSocial((s) => s.coBrowsePostId);
  const setCoBrowsePostId = useSocial((s) => s.setCoBrowsePostId);

  const [queueTab, setQueueTab] = useState<QueueTab>("todo");
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [slideIdx, setSlideIdx] = useState(0);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);

  const myPosts = useMemo(() => {
    const mine = hub.posts.filter(
      (p) => p.personId === currentUserId && p.status !== "skipped",
    );
    // If logged in as a teammate without seeded posts yet, show Sarah's sample queue only if none exist?
    // Keep strictly scoped to currentUserId so privacy & ownership stay accurate.
    return mine;
  }, [hub.posts, currentUserId]);

  const todoPosts = useMemo(
    () => myPosts.filter((p) => p.status !== "posted"),
    [myPosts],
  );
  const postedPosts = useMemo(
    () => myPosts.filter((p) => p.status === "posted"),
    [myPosts],
  );

  const visibleList = queueTab === "todo" ? todoPosts : postedPosts;

  const selected = useMemo(() => {
    if (activePostId) {
      const hit = myPosts.find((p) => p.id === activePostId);
      if (hit) return hit;
    }
    return visibleList[0] ?? myPosts[0] ?? null;
  }, [activePostId, myPosts, visibleList]);

  useEffect(() => {
    if (selected && selected.status === "posted" && queueTab === "todo") {
      if (activePostId === selected.id && todoPosts.length > 0) {
        setQueueTab("posted");
      }
    }
  }, [activePostId, queueTab, selected, todoPosts.length]);

  const selectedId = selected?.id ?? null;
  const selectedText = selected?.text ?? "";

  useEffect(() => {
    if (!selectedId) {
      setEditing(false);
      setSlideIdx(0);
      setDraftText("");
      return;
    }
    setEditing(false);
    setSlideIdx(0);
    setDraftText(selectedText);
  }, [selectedId, selectedText]);

  const connectedCount = useMemo(
    () => (profile?.accounts ?? []).filter((a) => a.connected).length,
    [profile],
  );
  const voiceCount = profile?.voiceRules.length ?? 0;

  const openPrivateSocialTab = (platform: SocialPlatformId, url?: string) => {
    const meta = PLATFORM_BY_ID[platform];
    openWorkspaceTab(
      {
        id: `social-private:${currentUserId}:${platform}`,
        title: `${meta.name} (Private)`,
        url: url || meta.url,
      },
      "split",
    );
  };

  const startBoltonCoBrowse = async (post: SocialPost) => {
    setActivePostId(post.id);
    setCoBrowsePostId(post.id);
    const meta = PLATFORM_BY_ID[post.platform];
    await useGovernanceStore.getState().attachBrowserSession({
      pageId: `social-private:${currentUserId}:${post.platform}`,
      actorId: "bolton",
      actorLabel: "Bolton",
      source: "agent",
      url: post.targetUrl || meta.composeUrl,
      step:
        post.taskKind === "reply"
          ? `Drafting reply to ${post.targetAuthor || "post"} in your private ${meta.name} tab`
          : `Filling ${meta.name} composer in your private session — paused for your click`,
    });
  };

  const saveEdit = async () => {
    if (!selected || !draftText.trim()) return;
    await socialApi.updatePost(hub.id, selected.id, { text: draftText.trim() });
    setEditing(false);
  };

  const handleSkip = async (post: SocialPost) => {
    await socialApi.updatePost(hub.id, post.id, { status: "skipped" });
    if (coBrowsePostId === post.id) setCoBrowsePostId(null);
    const next = todoPosts.find((p) => p.id !== post.id);
    setActivePostId(next?.id ?? null);
    toast.message("Skipped post");
  };

  const toggleClipUploaded = async (post: SocialPost) => {
    if (!post.asset) return;
    const uploaded = !post.asset.uploaded;
    await socialApi.updatePost(hub.id, post.id, {
      asset: {
        ...post.asset,
        uploaded,
        fileName: uploaded ? "jobsite-clip-9x16.mp4" : undefined,
      },
    });
    if (uploaded) toast.success("Clip attached — ready for Bolton");
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3.5 p-3 sm:p-4 overflow-hidden"
      style={{ background: "var(--b-page)" }}
    >
      {/* Left Floating Master Queue Rail */}
      <aside className="b-card w-full lg:w-80 shrink-0 flex flex-col min-h-0 max-h-[42vh] lg:max-h-none overflow-hidden">
        <div
          className="h-11 px-2.5 flex items-center justify-between gap-2 shrink-0"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div
            className="inline-flex items-center p-0.5 rounded-(--b-radius) gap-0.5"
            style={{ background: "var(--b-cement-200)" }}
          >
            {(
              [
                ["todo", `To do (${todoPosts.length})`],
                ["posted", `Posted (${postedPosts.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setQueueTab(id);
                  const first = id === "todo" ? todoPosts[0] : postedPosts[0];
                  setActivePostId(first?.id ?? null);
                  setCoBrowsePostId(null);
                }}
                className="px-2.5 py-1 rounded-(--b-radius-control) text-xs font-medium transition tabular-nums"
                style={
                  queueTab === id
                    ? {
                        background: "var(--b-white)",
                        color: "var(--b-pitch)",
                        boxShadow: "var(--b-shadow-xs)",
                      }
                    : { color: "var(--b-pitch-600)" }
                }
              >
                {label}
              </button>
            ))}
          </div>
          <span
            className="inline-flex items-center gap-1 text-[11px]"
            style={{ color: "var(--b-pitch-500)" }}
            title="Your accounts and sessions stay private to you"
          >
            <FaIcon name="lock" className="w-3 h-3" />
            Private
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-1.5 space-y-1">
          {visibleList.length === 0 ? (
            <div
              className="py-10 px-4 text-center text-xs"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {queueTab === "todo"
                ? "All caught up for today."
                : "Nothing posted yet."}
            </div>
          ) : (
            visibleList.map((post) => {
              const isSelected = selected?.id === post.id;
              const isReply = post.taskKind === "reply";
              return (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => {
                    setActivePostId(post.id);
                    if (coBrowsePostId && coBrowsePostId !== post.id) {
                      setCoBrowsePostId(null);
                    }
                  }}
                  className="w-full text-left px-2.5 py-2.5 rounded-(--b-radius) flex items-start gap-2.5 transition"
                  style={{
                    background: isSelected
                      ? "var(--b-selected-bg)"
                      : "transparent",
                  }}
                >
                  <PlatformTile
                    platform={post.platform}
                    size="sm"
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-xs font-medium truncate"
                        style={{
                          color: isReply
                            ? "var(--b-orange-900)"
                            : "var(--b-pitch)",
                        }}
                      >
                        {post.whenLabel}
                      </span>
                      {post.structure !== "single" && (
                        <span
                          className="text-[10px] shrink-0"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          {post.structure === "carousel"
                            ? "4 slides"
                            : "Thread"}
                        </span>
                      )}
                    </div>
                    <div
                      className="text-xs line-clamp-1"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {isReply
                        ? `${post.targetAuthor || "Reply"}: ${post.text}`
                        : post.text}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Quiet Pinned Footer: Private Accounts & Voice Memory */}
        <div
          className="px-2.5 py-2 flex items-center justify-between gap-2 shrink-0"
          style={{
            background: "var(--b-cement-50)",
            borderTop: "1px solid var(--b-line-card)",
          }}
        >
          <button
            type="button"
            onClick={() => setAccountsOpen(true)}
            className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-(--b-radius-control) text-xs font-medium b-hover-btn transition tabular-nums"
            style={{ color: "var(--b-pitch)" }}
          >
            <FaIcon
              name="lock"
              className="w-3 h-3"
              style={{ color: "var(--b-pitch-500)" }}
            />
            Accounts ({connectedCount}/6)
          </button>
          <button
            type="button"
            onClick={() => setVoiceOpen(true)}
            className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-(--b-radius-control) text-xs font-medium b-hover-btn transition tabular-nums"
            style={{ color: "var(--b-pitch)" }}
          >
            <FaIcon
              name="sparkles"
              className="w-3 h-3"
              style={{ color: "var(--b-blueprint)" }}
            />
            Voice ({voiceCount})
          </button>
        </div>
      </aside>

      {/* Right Floating Detail Preview & Live Bolton Co-Browse Stage */}
      <section className="b-card flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {!selected ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
            <FaIcon
              name="checkCircle"
              className="w-8 h-8"
              style={{ color: "var(--b-success-ink)" }}
            />
            <div className="b-h text-base">Queue clear</div>
            <Btn severity="secondary" onClick={() => setAccountsOpen(true)}>
              Manage private accounts
            </Btn>
          </div>
        ) : coBrowsePostId === selected.id ? (
          <BoltonCoBrowseStage
            key={selected.id}
            hubId={hub.id}
            post={selected}
            userName={currentPerson?.name || "You"}
            pageId={`social-private:${currentUserId}:${selected.platform}`}
            onOpenRealTab={() =>
              openPrivateSocialTab(
                selected.platform,
                selected.targetUrl ||
                  PLATFORM_BY_ID[selected.platform].composeUrl,
              )
            }
            onClose={() => setCoBrowsePostId(null)}
            onPublished={() => {
              setCoBrowsePostId(null);
              const next = todoPosts.find((p) => p.id !== selected.id);
              setActivePostId(next?.id ?? selected.id);
              toast.success(
                `Published to ${PLATFORM_BY_ID[selected.platform].name} · moved to Handled`,
              );
            }}
          />
        ) : (
          <>
            {/* Preview Top Bar */}
            <div
              className="px-4 h-12 flex items-center justify-between gap-3 shrink-0"
              style={{ borderBottom: "1px solid var(--b-line-card)" }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <PlatformTile platform={selected.platform} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="text-sm font-medium truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {PLATFORM_BY_ID[selected.platform].name}
                    </span>
                    <span
                      className="text-xs truncate"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {selected.whenLabel}
                    </span>
                  </div>
                </div>
                {selected.campaign && (
                  <Badge tone="plain" className="hidden sm:inline-flex">
                    {selected.campaign}
                  </Badge>
                )}
              </div>

              {selected.status !== "posted" && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <Btn
                    severity="tertiary-borderless"
                    size="xs"
                    onClick={() => setEditing((v) => !v)}
                  >
                    {editing ? "Cancel" : "Edit"}
                  </Btn>
                  <Btn
                    severity="tertiary-borderless"
                    size="xs"
                    action={() => handleSkip(selected)}
                  >
                    Skip
                  </Btn>
                </div>
              )}
            </div>

            {/* Spacious Native Post Preview Body */}
            <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-5 sm:p-6">
              <div className="max-w-xl mx-auto space-y-4">
                {/* Author line */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-medium shrink-0"
                      style={{
                        background: "var(--b-cement-200)",
                        color: "var(--b-pitch)",
                      }}
                    >
                      {currentPerson?.initials || "ME"}
                    </span>
                    <div>
                      <div
                        className="text-sm font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {currentPerson?.name || selected.personName}
                      </div>
                      <div
                        className="text-xs"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {currentPerson?.role || "Team"} ·{" "}
                        {profile?.accounts.find(
                          (a) => a.platform === selected.platform,
                        )?.handle || "Private session"}
                      </div>
                    </div>
                  </div>
                  {selected.taskKind === "reply" && (
                    <Badge tone="warn">Golden-hour reply</Badge>
                  )}
                </div>

                {/* Reply Context Quote */}
                {selected.taskKind === "reply" && selected.targetContext && (
                  <div
                    className="px-3.5 py-2.5 rounded-(--b-radius) text-xs space-y-1"
                    style={{
                      background: "var(--b-cement-100)",
                      borderLeft: "2px solid var(--b-blueprint)",
                    }}
                  >
                    <div
                      className="font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      Replying to {selected.targetAuthor || "thread"}
                    </div>
                    <div style={{ color: "var(--b-pitch-600)" }}>
                      {selected.targetContext}
                    </div>
                  </div>
                )}

                {/* Post Copy or Inline Editor (auto-learns Voice Memory on save) */}
                {editing ? (
                  <div className="space-y-2.5">
                    <Textarea
                      rows={5}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Btn
                        severity="tertiary-borderless"
                        size="xs"
                        onClick={() => {
                          setEditing(false);
                          setDraftText(selected.text);
                        }}
                      >
                        Cancel
                      </Btn>
                      <Btn severity="info" size="xs" action={saveEdit}>
                        Save &amp; update voice
                      </Btn>
                    </div>
                  </div>
                ) : selected.structure === "thread" &&
                  selected.thread &&
                  selected.thread.length > 0 ? (
                  <div className="space-y-2.5">
                    {selected.thread.map((line, i) => (
                      <div
                        key={line}
                        className="p-3.5 rounded-(--b-radius) text-sm leading-relaxed"
                        style={{ background: "var(--b-cement-100)" }}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span
                            className="text-[11px] font-medium tabular-nums"
                            style={{ color: "var(--b-pitch-500)" }}
                          >
                            Post {i + 1} / {selected.thread?.length}
                          </span>
                        </div>
                        <p style={{ color: "var(--b-pitch)" }}>{line}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p
                    className="text-sm leading-relaxed whitespace-pre-wrap"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {selected.text}
                  </p>
                )}

                {/* Interactive 4-Slide PDF Carousel Preview */}
                {selected.structure === "carousel" &&
                  selected.slides &&
                  selected.slides.length > 0 && (
                    <div
                      className="rounded-(--b-radius-card) p-4 space-y-3"
                      style={{ background: "var(--b-cement-100)" }}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-pitch-600)" }}
                        >
                          PDF Carousel
                        </span>
                        <div className="flex items-center gap-1.5 tabular-nums">
                          <button
                            type="button"
                            aria-label="Previous slide"
                            disabled={slideIdx === 0}
                            onClick={() =>
                              setSlideIdx((i) => Math.max(0, i - 1))
                            }
                            className="w-6 h-6 rounded-(--b-radius-control) inline-flex items-center justify-center b-hover-btn disabled:opacity-35"
                          >
                            <FaIcon name="arrowLeft" className="w-3 h-3" />
                          </button>
                          <span style={{ color: "var(--b-pitch)" }}>
                            {slideIdx + 1} / {selected.slides.length}
                          </span>
                          <button
                            type="button"
                            aria-label="Next slide"
                            disabled={slideIdx >= selected.slides.length - 1}
                            onClick={() =>
                              setSlideIdx((i) =>
                                Math.min(
                                  (selected.slides?.length ?? 1) - 1,
                                  i + 1,
                                ),
                              )
                            }
                            className="w-6 h-6 rounded-(--b-radius-control) inline-flex items-center justify-center b-hover-btn disabled:opacity-35"
                          >
                            <FaIcon name="arrowRight" className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div
                        className="rounded-(--b-radius) p-5 min-h-[120px] flex flex-col justify-between"
                        style={{
                          background: "var(--b-white)",
                          border: "1px solid var(--b-line-card)",
                        }}
                      >
                        <div className="b-h text-base">
                          {selected.slides[slideIdx]?.title}
                        </div>
                        <p
                          className="text-xs leading-relaxed mt-2"
                          style={{ color: "var(--b-pitch-600)" }}
                        >
                          {selected.slides[slideIdx]?.body}
                        </p>
                      </div>
                    </div>
                  )}

                {/* Auto Graphic Preview */}
                {selected.asset?.mode === "auto" &&
                  selected.structure !== "carousel" && (
                    <div
                      className="rounded-(--b-radius-card) p-4 space-y-2.5"
                      style={{ background: "var(--b-cement-100)" }}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-pitch-600)" }}
                        >
                          {selected.asset.kind || "Auto graphic"}
                        </span>
                        <Badge tone="plain">Ready</Badge>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div
                          className="rounded-(--b-radius) p-3.5"
                          style={{ background: "var(--b-white)" }}
                        >
                          <div
                            className="text-xs"
                            style={{ color: "var(--b-pitch-500)" }}
                          >
                            {selected.asset.leftTitle || "Before"}
                          </div>
                          <div className="b-h text-lg mt-1 tabular-nums">
                            {selected.asset.leftStat || "4 days"}
                          </div>
                        </div>
                        <div
                          className="rounded-(--b-radius) p-3.5"
                          style={{
                            background: "var(--b-blueprint-50)",
                            color: "var(--b-blueprint)",
                          }}
                        >
                          <div className="text-xs opacity-80">
                            {selected.asset.rightTitle || "With Bolster"}
                          </div>
                          <div className="b-h text-lg mt-1 tabular-nums">
                            {selected.asset.rightStat || "58 sec"}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                {/* Shoot Cue + 1-click Attach Clip */}
                {selected.asset?.mode === "shoot" && (
                  <div
                    className="rounded-(--b-radius-card) p-3.5 flex items-center justify-between gap-3"
                    style={{
                      background: "var(--b-cement-100)",
                      border: "1px dashed var(--b-line-input)",
                    }}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs font-medium">
                        <FaIcon
                          name="video"
                          className="w-3.5 h-3.5"
                          style={{ color: "var(--b-blueprint)" }}
                        />
                        <span style={{ color: "var(--b-pitch)" }}>
                          {selected.asset.uploaded
                            ? selected.asset.fileName || "Clip attached"
                            : `Shoot cue · ${selected.asset.shotLength || "20s"}`}
                        </span>
                      </div>
                      <div
                        className="text-xs"
                        style={{ color: "var(--b-pitch-600)" }}
                      >
                        {selected.asset.cue}
                      </div>
                    </div>
                    <Btn
                      severity={
                        selected.asset.uploaded ? "secondary" : "tertiary"
                      }
                      size="xs"
                      icon={selected.asset.uploaded ? "check" : "upload"}
                      action={() => toggleClipUploaded(selected)}
                    >
                      {selected.asset.uploaded ? "Attached" : "Attach clip"}
                    </Btn>
                  </div>
                )}

                {/* First Comment Strip (organic reach best practice) */}
                {selected.firstComment && (
                  <div
                    className="px-3.5 py-2.5 rounded-(--b-radius) flex items-center justify-between gap-2 text-xs"
                    style={{ background: "var(--b-cement-100)" }}
                  >
                    <span
                      className="inline-flex items-center gap-1.5 font-medium shrink-0"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      <FaIcon name="message" className="w-3.5 h-3.5" />
                      1st comment
                    </span>
                    <span
                      className="truncate"
                      style={{ color: "var(--b-blueprint)" }}
                    >
                      {selected.firstComment}
                    </span>
                  </div>
                )}

                {/* Posted Performance Row */}
                {selected.status === "posted" && selected.metrics && (
                  <div
                    className="grid grid-cols-3 gap-2.5 pt-2"
                    style={{ borderTop: "1px solid var(--b-line-card)" }}
                  >
                    {(
                      [
                        ["Saves", selected.metrics.saves],
                        ["Replies", selected.metrics.replies],
                        ["Leads", selected.metrics.leads],
                      ] as const
                    ).map(([label, val]) => (
                      <div
                        key={label}
                        className="rounded-(--b-radius) px-3 py-2.5"
                        style={{ background: "var(--b-cement-100)" }}
                      >
                        <div
                          className="text-xs"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          {label}
                        </div>
                        <div className="b-h text-lg tabular-nums mt-0.5">
                          {val}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Primary Action Footer */}
            <div
              className="px-4 py-3 flex items-center justify-between gap-3 shrink-0"
              style={{ borderTop: "1px solid var(--b-line-card)" }}
            >
              <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
                {selected.status === "posted"
                  ? `Posted · ${selected.whenLabel}`
                  : `Queued by ${selected.source}`}
              </span>
              {selected.status !== "posted" ? (
                <Btn
                  severity="bolster"
                  size="md"
                  icon="bolt"
                  action={() => startBoltonCoBrowse(selected)}
                >
                  {selected.taskKind === "reply"
                    ? "Reply with Bolton"
                    : "Post with Bolton"}
                </Btn>
              ) : (
                <Badge tone="plain" icon="check">
                  Posted
                </Badge>
              )}
            </div>
          </>
        )}
      </section>

      {accountsOpen && (
        <PrivateAccountsDialog
          profile={profile}
          onClose={() => setAccountsOpen(false)}
          onOpenTab={openPrivateSocialTab}
        />
      )}
      {voiceOpen && (
        <VoiceMemoryDialog
          profile={profile}
          onClose={() => setVoiceOpen(false)}
        />
      )}
    </div>
  );
}

function BoltonCoBrowseStage({
  hubId,
  post,
  userName,
  pageId,
  onOpenRealTab,
  onClose,
  onPublished,
}: {
  hubId: string;
  post: SocialPost;
  userName: string;
  pageId: string;
  onOpenRealTab: () => void;
  onClose: () => void;
  onPublished: () => void;
}) {
  const plat = PLATFORM_BY_ID[post.platform];
  const session = useGovernanceStore((s) => s.browserSessions[pageId]);
  const [stepIndex, setStepIndex] = useState(0);
  const [humanControl, setHumanControl] = useState(false);

  const steps = useMemo(
    () => [
      `Opened private ${plat.name} session`,
      post.taskKind === "reply"
        ? `Located ${post.targetAuthor || "thread"} composer`
        : "Filled post copy & media",
      post.firstComment
        ? "Queued 1st comment link · Paused for your click"
        : "Paused for your final click",
    ],
    [plat.name, post.firstComment, post.targetAuthor, post.taskKind],
  );

  useEffect(() => {
    setStepIndex(0);
    const t1 = window.setTimeout(() => setStepIndex(1), 420);
    const t2 = window.setTimeout(() => setStepIndex(2), 900);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  const toggleTakeover = async () => {
    const next = !humanControl;
    setHumanControl(next);
    await useGovernanceStore
      .getState()
      .controlBrowserSession(pageId, next ? "takeover" : "handback");
  };

  const handlePublish = async () => {
    await socialApi.publishPost(hubId, post.id);
    await useGovernanceStore
      .getState()
      .controlBrowserSession(pageId, "release");
    onPublished();
  };

  const handleCancel = async () => {
    await useGovernanceStore
      .getState()
      .controlBrowserSession(pageId, "release");
    onClose();
  };

  const ready = stepIndex >= 2;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Private Co-Browse Chrome */}
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          background: "var(--b-cement-100)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <PlatformTile platform={post.platform} size="sm" />
          <span
            className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full"
            style={{
              background: "var(--b-white)",
              color: "var(--b-pitch)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <FaIcon name="lock" className="w-3 h-3" />
            Private to {userName}
          </span>
          <span
            className="text-xs truncate hidden sm:inline"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {(post.targetUrl || plat.composeUrl).replace(/^https?:\/\//, "")}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Btn
            severity="tertiary"
            size="xs"
            icon="panelRight"
            onClick={onOpenRealTab}
          >
            Open split tab
          </Btn>
          <Btn
            severity="secondary"
            size="xs"
            icon={humanControl ? "play" : "hand"}
            action={toggleTakeover}
          >
            {humanControl || session?.control === "human"
              ? "Hand back"
              : "Take over"}
          </Btn>
        </div>
      </div>

      {/* Live Steps + Pre-filled Native Composer */}
      <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-5 sm:p-6">
        <div className="max-w-xl mx-auto space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {steps.map((label, i) => {
              const done = i <= stepIndex;
              return (
                <span
                  key={label}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium"
                  style={{
                    background: done
                      ? "var(--b-blueprint-50)"
                      : "var(--b-cement-100)",
                    color: done ? "var(--b-blueprint)" : "var(--b-pitch-500)",
                  }}
                >
                  <FaIcon
                    name={done ? "check" : "clock"}
                    className="w-3 h-3 shrink-0"
                  />
                  {label}
                </span>
              );
            })}
          </div>

          <div
            className="rounded-(--b-radius-card) p-4 space-y-3"
            style={{
              background: "var(--b-cement-100)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
                {plat.name} composer
              </span>
              <span
                className="font-medium"
                style={{
                  color: humanControl
                    ? "var(--b-orange-900)"
                    : "var(--b-success-ink)",
                }}
              >
                {humanControl
                  ? "You have control"
                  : ready
                    ? "Ready for your click"
                    : "Bolton drafting…"}
              </span>
            </div>
            <div
              className="rounded-(--b-radius) p-3.5 text-sm leading-relaxed whitespace-pre-wrap"
              style={{
                background: "var(--b-white)",
                color: "var(--b-pitch)",
                border: "1px solid var(--b-line-card)",
              }}
            >
              {post.structure === "thread" && post.thread
                ? post.thread.join("\n\n")
                : post.text}
            </div>
            {post.asset && (
              <div
                className="flex items-center gap-2 text-xs px-3 py-2 rounded-(--b-radius)"
                style={{ background: "var(--b-white)" }}
              >
                <FaIcon
                  name={post.asset.mode === "shoot" ? "video" : "image"}
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--b-blueprint)" }}
                />
                <span style={{ color: "var(--b-pitch)" }}>
                  {post.asset.fileName ||
                    post.asset.kind ||
                    post.asset.cue ||
                    "Attached media"}
                </span>
              </div>
            )}
            {post.firstComment && (
              <div
                className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-(--b-radius)"
                style={{ background: "var(--b-white)" }}
              >
                <span style={{ color: "var(--b-pitch-500)" }}>
                  Auto 1st comment after publish
                </span>
                <span
                  className="truncate font-medium"
                  style={{ color: "var(--b-blueprint)" }}
                >
                  {post.firstComment}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Confirm Bar */}
      <div
        className="px-4 py-3 flex items-center justify-between gap-3 shrink-0"
        style={{ borderTop: "1px solid var(--b-line-card)" }}
      >
        <Btn severity="tertiary-borderless" action={handleCancel}>
          Back to preview
        </Btn>
        <Btn
          severity="bolster"
          size="md"
          icon="check"
          disabled={!ready}
          action={handlePublish}
        >
          {post.taskKind === "reply"
            ? `Post reply on ${plat.name}`
            : `Publish to ${plat.name}`}
        </Btn>
      </div>
    </div>
  );
}

function PrivateAccountsDialog({
  profile,
  onClose,
  onOpenTab,
}: {
  profile: SocialPrivateProfile | null;
  onClose: () => void;
  onOpenTab: (platform: SocialPlatformId) => void;
}) {
  const [handles, setHandles] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const acc of profile?.accounts ?? []) {
      map[acc.platform] = acc.handle;
    }
    return map;
  });

  return (
    <HqDialog
      title="Your private social accounts"
      onClose={onClose}
      wide
      footer={
        <Btn severity="bolster" onClick={onClose}>
          Done
        </Btn>
      }
    >
      <div className="space-y-2">
        {SOCIAL_PLATFORMS.map((plat) => {
          const acc = profile?.accounts.find((a) => a.platform === plat.id);
          const connected = Boolean(acc?.connected);
          return (
            <div
              key={plat.id}
              className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-3 py-2.5 rounded-(--b-radius)"
              style={{ background: "var(--b-cement-100)" }}
            >
              <PlatformTile platform={plat.id} />
              <div className="w-24 shrink-0">
                <div
                  className="text-xs font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {plat.name}
                </div>
                <div
                  className="text-[11px]"
                  style={{
                    color: connected
                      ? "var(--b-success-ink)"
                      : "var(--b-pitch-500)",
                  }}
                >
                  {connected ? "Connected" : "Off"}
                </div>
              </div>
              <div className="flex-1 min-w-[140px]">
                <Input
                  value={handles[plat.id] ?? ""}
                  placeholder={`@${plat.id} handle (private)`}
                  onChange={(e) =>
                    setHandles((prev) => ({
                      ...prev,
                      [plat.id]: e.target.value,
                    }))
                  }
                  onBlur={() => {
                    const val = (handles[plat.id] ?? "").trim();
                    if (val !== (acc?.handle ?? "")) {
                      void socialApi.updateMyAccount(plat.id, { handle: val });
                    }
                  }}
                />
              </div>
              <Btn
                severity="tertiary"
                size="xs"
                icon="external"
                onClick={() => onOpenTab(plat.id)}
              >
                {connected ? "Open tab" : "Sign in"}
              </Btn>
              <Switch
                checked={connected}
                aria-label={`Toggle ${plat.name}`}
                onChange={(next) =>
                  void socialApi.updateMyAccount(plat.id, {
                    connected: next,
                    handle: (handles[plat.id] ?? "").trim(),
                  })
                }
              />
            </div>
          );
        })}
      </div>
    </HqDialog>
  );
}

function VoiceMemoryDialog({
  profile,
  onClose,
}: {
  profile: SocialPrivateProfile | null;
  onClose: () => void;
}) {
  const [summary, setSummary] = useState(
    profile?.voiceSummary || "Direct & authentic",
  );
  const [newRule, setNewRule] = useState("");
  const rules = profile?.voiceRules ?? [];

  const addRule = async () => {
    const clean = newRule.trim();
    if (!clean) return;
    await socialApi.updateMyVoice({ addRule: clean });
    setNewRule("");
  };

  const removeRule = async (rule: string) => {
    await socialApi.updateMyVoice({
      voiceRules: rules.filter((r) => r !== rule),
    });
  };

  return (
    <HqDialog
      title="Voice memory"
      onClose={onClose}
      footer={
        <Btn severity="bolster" onClick={onClose}>
          Done
        </Btn>
      }
    >
      <div className="space-y-4">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Input
              label="Voice style"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>
          <Btn
            severity="secondary"
            action={() => socialApi.updateMyVoice({ voiceSummary: summary })}
          >
            Save
          </Btn>
        </div>

        <div className="space-y-2">
          <div
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Learned rules ({rules.length})
          </div>
          {rules.length === 0 ? (
            <div className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              Edit any post draft and Bolton learns your phrasing automatically.
            </div>
          ) : (
            <div className="space-y-1.5">
              {rules.map((rule) => (
                <div
                  key={rule}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-(--b-radius) text-xs"
                  style={{ background: "var(--b-cement-100)" }}
                >
                  <span style={{ color: "var(--b-pitch)" }}>{rule}</span>
                  <button
                    type="button"
                    aria-label="Remove voice rule"
                    onClick={() => void removeRule(rule)}
                    className="b-icon-btn b-hover-btn"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    <FaIcon name="x" className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Input
            value={newRule}
            placeholder="Add rule (e.g. Never use exclamation marks)"
            onChange={(e) => setNewRule(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void addRule();
            }}
          />
          <Btn severity="info" disabled={!newRule.trim()} action={addRule}>
            Add
          </Btn>
        </div>
      </div>
    </HqDialog>
  );
}
