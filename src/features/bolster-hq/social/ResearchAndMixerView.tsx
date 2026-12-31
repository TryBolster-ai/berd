import { useEffect, useMemo, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { Badge, Btn, Choose, Input, Switch, Textarea } from "../ui";
import { buildMixedDraft, LifecyclePill, PlatformTile } from "./parts";
import {
  SOCIAL_PLATFORMS,
  type SocialHub,
  type SocialPlatformId,
  type SocialRosterEntry,
} from "./types";
import { socialApi } from "./useSocial";

type ResearchTab = "formats" | "hooks" | "topics" | "watch";

const STRUCTURE_OPTIONS = [
  { value: "single" as const, label: "Single post" },
  { value: "carousel" as const, label: "4-slide Carousel" },
  { value: "thread" as const, label: "3-post Thread" },
];

const ASSET_OPTIONS = [
  { value: "auto" as const, label: "Auto graphic" },
  { value: "shoot" as const, label: "Shoot cue" },
  { value: "none" as const, label: "Text only" },
];

const SCHEDULE_OPTIONS = [
  { value: "Today at 2:00 PM|Mon|2:00p", label: "Today at 2:00 PM" },
  { value: "Tomorrow at 9:00 AM|Tue|9:00a", label: "Tomorrow at 9:00 AM" },
  { value: "Wed at 11:30 AM|Wed|11:30a", label: "Wed at 11:30 AM" },
  { value: "Thu at 2:00 PM|Thu|2:00p", label: "Thu at 2:00 PM" },
];

const REPURPOSE_KINDS = [
  { value: "PR", label: "GitHub PR" },
  { value: "Loom", label: "Loom video" },
  { value: "Call", label: "Sales call" },
  { value: "Voice", label: "Voice memo" },
];

/**
 * Release 1010 Floating Master-Detail Research Engine & Post Mixer.
 *
 * Left floating card: Formats (lifecycle + Retire/Restore), Hooks, Topics (Product tie-ins), Watch (Outliers).
 * Right floating card: 1-line clickable formula (`Topic + Hook + Format → Product tie-in`), 4 compact selectors,
 * Repurpose modal, and 1-click dispatch to teammate's Needs you (or direct Brand Vault publish).
 */
export function ResearchAndMixerView({
  hub,
  roster,
}: {
  hub: SocialHub;
  roster: SocialRosterEntry[];
}) {
  const [leftTab, setLeftTab] = useState<ResearchTab>("formats");
  const [selectedFormatId, setSelectedFormatId] = useState<string>(
    hub.formats[0]?.id ?? "",
  );
  const [selectedHookId, setSelectedHookId] = useState<string>(
    hub.hooks[0]?.id ?? "",
  );
  const [selectedTopicId, setSelectedTopicId] = useState<string>(
    hub.topics[0]?.id ?? "",
  );

  const [personId, setPersonId] = useState<string>("sarah");
  const [platform, setPlatform] = useState<SocialPlatformId>("linkedin");
  const [structure, setStructure] = useState<"single" | "thread" | "carousel">(
    "single",
  );
  const [assetMode, setAssetMode] = useState<"auto" | "shoot" | "none">("auto");
  const [firstCommentOn, setFirstCommentOn] = useState(true);
  const [scheduleSlot, setScheduleSlot] = useState(SCHEDULE_OPTIONS[1].value);
  const [draftText, setDraftText] = useState("");
  const [firstComment, setFirstComment] = useState("");

  const [repurposeOpen, setRepurposeOpen] = useState(false);
  const [addWatchOpen, setAddWatchOpen] = useState(false);
  const [watchHandle, setWatchHandle] = useState("");
  const [watchPlatform, setWatchPlatform] =
    useState<SocialPlatformId>("linkedin");

  const activeFormat = useMemo(
    () => hub.formats.find((f) => f.id === selectedFormatId) ?? hub.formats[0],
    [hub.formats, selectedFormatId],
  );
  const activeHook = useMemo(
    () => hub.hooks.find((h) => h.id === selectedHookId) ?? hub.hooks[0],
    [hub.hooks, selectedHookId],
  );
  const activeTopic = useMemo(
    () => hub.topics.find((t) => t.id === selectedTopicId) ?? hub.topics[0],
    [hub.topics, selectedTopicId],
  );

  const personOptions = useMemo(() => {
    const list = roster.length
      ? roster
      : [
          {
            id: "brand",
            kind: "brand" as const,
            name: hub.brandHandle,
            role: "Brand · Vault",
            initials: "B",
            connectedPlatforms: ["linkedin", "x"] as SocialPlatformId[],
            voiceSummary: "Release 1010",
            voiceRuleCount: 5,
            weeklyCap: 10,
            weeklyUsed: 1,
            saves: 0,
            leads: 0,
          },
          {
            id: "sarah",
            kind: "person" as const,
            name: "Sarah Chen",
            role: "Lead engineer",
            initials: "SC",
            connectedPlatforms: ["linkedin", "x"] as SocialPlatformId[],
            voiceSummary: "Technical builder",
            voiceRuleCount: 3,
            weeklyCap: 2,
            weeklyUsed: 1,
            saves: 0,
            leads: 0,
          },
        ];
    return list.map((r) => ({
      value: r.id,
      label: r.kind === "brand" ? `${r.name} (Vault)` : r.name,
      description: `${r.connectedPlatforms.length} connected · ${r.voiceSummary}`,
    }));
  }, [roster, hub.brandHandle]);

  const platformOptions = useMemo(
    () =>
      SOCIAL_PLATFORMS.map((p) => ({
        value: p.id,
        label: p.name,
      })),
    [],
  );

  const targetEntry = useMemo(
    () => roster.find((r) => r.id === personId),
    [roster, personId],
  );

  const mixed = useMemo(
    () =>
      buildMixedDraft({
        topic: activeTopic,
        hook: activeHook,
        format: activeFormat,
        personId,
        personName: targetEntry?.name || personId,
        platform,
        structure,
        assetMode,
        domain: hub.domain,
        firstCommentOn,
      }),
    [
      activeTopic,
      activeHook,
      activeFormat,
      personId,
      targetEntry?.name,
      platform,
      structure,
      assetMode,
      hub.domain,
      firstCommentOn,
    ],
  );

  useEffect(() => {
    setDraftText(mixed.text);
    setFirstComment(mixed.firstComment);
  }, [mixed.text, mixed.firstComment]);

  const shuffleMix = () => {
    const activeFormats = hub.formats.filter((f) => f.lifecycle !== "retired");
    if (activeFormats.length > 1) {
      const idx = activeFormats.findIndex((f) => f.id === activeFormat?.id);
      const next = activeFormats[(idx + 1) % activeFormats.length];
      setSelectedFormatId(next.id);
      setStructure(next.structureDefault);
      setAssetMode(next.assetDefault);
    }
    if (hub.hooks.length > 1) {
      const idx = hub.hooks.findIndex((h) => h.id === activeHook?.id);
      setSelectedHookId(hub.hooks[(idx + 1) % hub.hooks.length].id);
    }
    if (hub.topics.length > 1) {
      const idx = hub.topics.findIndex((t) => t.id === activeTopic?.id);
      setSelectedTopicId(hub.topics[(idx + 1) % hub.topics.length].id);
    }
  };

  const dispatchPost = async () => {
    if (!draftText.trim()) return;
    const [whenLabel, day, time] = scheduleSlot.split("|");
    await socialApi.createPost(hub.id, {
      personId,
      personName:
        personId === "brand" ? hub.brandHandle : targetEntry?.name || personId,
      platform,
      campaign: activeTopic?.title || "Mixed",
      whenLabel,
      day,
      time,
      structure,
      formatId: activeFormat?.id ?? null,
      topicId: activeTopic?.id ?? null,
      hookId: activeHook?.id ?? null,
      firstComment: firstCommentOn ? firstComment.trim() : "",
      slides: structure === "carousel" ? mixed.slides : undefined,
      thread: structure === "thread" ? mixed.thread : undefined,
      asset: mixed.asset,
      text: draftText.trim(),
    });
  };

  const addWatchlistItem = async () => {
    if (!watchHandle.trim()) return;
    await socialApi.addWatchlist(hub.id, {
      handle: watchHandle.trim(),
      platform: watchPlatform,
    });
    setWatchHandle("");
    setAddWatchOpen(false);
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3.5 p-3 sm:p-4 overflow-hidden"
      style={{ background: "var(--b-page)" }}
    >
      {/* Left Floating Research Library Rail */}
      <aside className="b-card w-full lg:w-[360px] shrink-0 flex flex-col min-h-0 max-h-[45vh] lg:max-h-none overflow-hidden">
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
                ["formats", "Formats"],
                ["hooks", "Hooks"],
                ["topics", "Topics"],
                ["watch", "Watch"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setLeftTab(id)}
                className="px-2.5 py-1 rounded-(--b-radius-control) text-xs font-medium transition"
                style={
                  leftTab === id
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
        </div>

        {/* Contextual Toolbar */}
        <div
          className="px-3 py-2 flex items-center justify-between gap-2 shrink-0"
          style={{
            background: "var(--b-cement-50)",
            borderBottom: "1px solid var(--b-line-card)",
          }}
        >
          {leftTab === "formats" && (
            <>
              <span
                className="text-xs tabular-nums"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {hub.formats.filter((f) => f.lifecycle !== "retired").length}{" "}
                active
              </span>
              <div className="flex items-center gap-1.5">
                <Btn
                  severity="tertiary"
                  size="xs"
                  icon="refresh"
                  action={() => socialApi.syncOutcomes(hub.id)}
                >
                  Sync saves
                </Btn>
                <Btn
                  severity="secondary"
                  size="xs"
                  icon="sparkles"
                  action={() => socialApi.scanResearch(hub.id)}
                >
                  Scan
                </Btn>
              </div>
            </>
          )}
          {leftTab === "hooks" && (
            <span
              className="text-xs tabular-nums"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {hub.hooks.length} proven hooks
            </span>
          )}
          {leftTab === "topics" && (
            <span
              className="text-xs tabular-nums"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {hub.topics.length} topics mapped to product
            </span>
          )}
          {leftTab === "watch" && (
            <>
              <span
                className="text-xs tabular-nums"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {hub.watchlist.length} creators tracked
              </span>
              <Btn
                severity="secondary"
                size="xs"
                icon="plus"
                onClick={() => setAddWatchOpen((v) => !v)}
              >
                Track handle
              </Btn>
            </>
          )}
        </div>

        {/* Inline Watchlist Add Form */}
        {leftTab === "watch" && addWatchOpen && (
          <div
            className="p-2.5 flex items-center gap-1.5 shrink-0"
            style={{ borderBottom: "1px solid var(--b-line-card)" }}
          >
            <Input
              value={watchHandle}
              placeholder="@handle"
              onChange={(e) => setWatchHandle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void addWatchlistItem();
              }}
            />
            <Choose
              searchable={false}
              className="w-28 shrink-0"
              options={platformOptions}
              value={watchPlatform}
              onChange={(v) => v && setWatchPlatform(v)}
            />
            <Btn
              severity="info"
              size="xs"
              disabled={!watchHandle.trim()}
              action={addWatchlistItem}
            >
              Add
            </Btn>
          </div>
        )}

        {/* Research Items List */}
        <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-1.5 space-y-1">
          {leftTab === "formats" &&
            hub.formats.map((fmt) => {
              const isSelected = activeFormat?.id === fmt.id;
              const isRetired = fmt.lifecycle === "retired";
              return (
                <div
                  key={fmt.id}
                  className="rounded-(--b-radius) p-2.5 transition"
                  style={{
                    background: isSelected
                      ? "var(--b-selected-bg)"
                      : "transparent",
                    opacity: isRetired ? 0.65 : 1,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFormatId(fmt.id);
                        setStructure(fmt.structureDefault);
                        setAssetMode(fmt.assetDefault);
                        if (fmt.platforms[0]) setPlatform(fmt.platforms[0]);
                      }}
                      className="text-left min-w-0 flex-1 space-y-1"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="text-xs font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {fmt.name}
                        </span>
                        <LifecyclePill lifecycle={fmt.lifecycle} />
                      </div>
                      <div
                        className="text-[11px] line-clamp-1"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {fmt.spec}
                      </div>
                    </button>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className="text-xs font-medium tabular-nums"
                        style={{
                          color: fmt.savesLift.startsWith("-")
                            ? "var(--b-danger-ink)"
                            : "var(--b-success-ink)",
                        }}
                      >
                        {fmt.savesLift}
                      </span>
                      {fmt.lifecycle === "stale" ? (
                        <button
                          type="button"
                          onClick={() =>
                            void socialApi.setFormatLifecycle(
                              hub.id,
                              fmt.id,
                              "retired",
                            )
                          }
                          className="text-[11px] font-medium hover:underline"
                          style={{ color: "var(--b-danger-ink)" }}
                        >
                          Retire
                        </button>
                      ) : isRetired ? (
                        <button
                          type="button"
                          onClick={() =>
                            void socialApi.setFormatLifecycle(
                              hub.id,
                              fmt.id,
                              "rising",
                            )
                          }
                          className="text-[11px] font-medium hover:underline"
                          style={{ color: "var(--b-blueprint)" }}
                        >
                          Restore
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}

          {leftTab === "hooks" &&
            hub.hooks.map((hk) => {
              const isSelected = activeHook?.id === hk.id;
              return (
                <button
                  key={hk.id}
                  type="button"
                  onClick={() => setSelectedHookId(hk.id)}
                  className="w-full text-left rounded-(--b-radius) p-2.5 space-y-1 transition"
                  style={{
                    background: isSelected
                      ? "var(--b-selected-bg)"
                      : "transparent",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="plain">{hk.tag}</Badge>
                    <span
                      className="text-xs font-medium tabular-nums"
                      style={{ color: "var(--b-success-ink)" }}
                    >
                      {hk.lift}
                    </span>
                  </div>
                  <div
                    className="text-xs leading-snug"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {hk.pattern}
                  </div>
                </button>
              );
            })}

          {leftTab === "topics" &&
            hub.topics.map((tp) => {
              const isSelected = activeTopic?.id === tp.id;
              return (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() => setSelectedTopicId(tp.id)}
                  className="w-full text-left rounded-(--b-radius) p-2.5 space-y-1 transition"
                  style={{
                    background: isSelected
                      ? "var(--b-selected-bg)"
                      : "transparent",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {tp.title}
                    </span>
                    <Badge tone={tp.heat === "Hot" ? "warn" : "info"}>
                      {tp.heat}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className="font-medium truncate"
                      style={{ color: "var(--b-blueprint)" }}
                    >
                      → {tp.productTie}
                    </span>
                    <span
                      className="shrink-0"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {tp.source}
                    </span>
                  </div>
                </button>
              );
            })}

          {leftTab === "watch" &&
            hub.watchlist.map((item) => (
              <div
                key={item.id}
                className="rounded-(--b-radius) p-2.5 space-y-1.5"
                style={{ background: "var(--b-cement-100)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <PlatformTile platform={item.platform} size="xs" />
                    <span
                      className="text-xs font-medium truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {item.handle}
                    </span>
                  </div>
                  <Badge tone="brand">{item.mult} outlier</Badge>
                </div>
                <div
                  className="text-[11px]"
                  style={{ color: "var(--b-pitch-600)" }}
                >
                  {item.extractedFormat} · {item.outlierViews} vs{" "}
                  {item.baseline}
                </div>
                <div className="flex justify-end">
                  {item.extracted ? (
                    <Badge tone="plain" icon="check">
                      Extracted
                    </Badge>
                  ) : (
                    <Btn
                      severity="tertiary"
                      size="xs"
                      action={async () => {
                        const res = await socialApi.extractWatchlist(
                          hub.id,
                          item.id,
                        );
                        setSelectedFormatId(res.format.id);
                        setSelectedHookId(res.hook.id);
                        setLeftTab("formats");
                      }}
                    >
                      → Extract format &amp; hook
                    </Btn>
                  )}
                </div>
              </div>
            ))}
        </div>
      </aside>

      {/* Right Floating Simplified Post Mixer */}
      <section className="b-card flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {/* 1-Line Clickable Formula Header */}
        <div
          className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div className="flex flex-wrap items-center gap-1.5 text-xs min-w-0">
            <button
              type="button"
              onClick={() => setLeftTab("topics")}
              className="px-2 py-1 rounded-(--b-radius-control) font-medium transition b-hover-btn"
              style={{
                background: "var(--b-cement-200)",
                color: "var(--b-pitch)",
              }}
            >
              {activeTopic?.title || "Topic"}
            </button>
            <span style={{ color: "var(--b-pitch-400)" }}>+</span>
            <button
              type="button"
              onClick={() => setLeftTab("hooks")}
              className="px-2 py-1 rounded-(--b-radius-control) font-medium transition b-hover-btn"
              style={{
                background: "var(--b-cement-200)",
                color: "var(--b-pitch)",
              }}
            >
              {activeHook?.tag || "Hook"}
            </button>
            <span style={{ color: "var(--b-pitch-400)" }}>+</span>
            <button
              type="button"
              onClick={() => setLeftTab("formats")}
              className="px-2 py-1 rounded-(--b-radius-control) font-medium transition b-hover-btn"
              style={{
                background: "var(--b-cement-200)",
                color: "var(--b-pitch)",
              }}
            >
              {activeFormat?.name || "Format"}
            </button>
            <span style={{ color: "var(--b-pitch-400)" }}>→</span>
            <span
              className="px-2 py-1 rounded-(--b-radius-control) font-medium"
              style={{
                background: "var(--b-blueprint-50)",
                color: "var(--b-blueprint)",
              }}
            >
              {activeTopic?.productTie || "Product tie-in"}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Btn
              severity="secondary"
              size="xs"
              icon="sparkles"
              onClick={() => setRepurposeOpen(true)}
            >
              Repurpose
            </Btn>
            <Btn
              severity="tertiary"
              size="xs"
              icon="refresh"
              onClick={shuffleMix}
            >
              Shuffle
            </Btn>
          </div>
        </div>

        {/* Mixer Body */}
        <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            <Choose
              label="Account"
              options={personOptions}
              value={personId}
              onChange={(v) => v && setPersonId(v)}
            />
            <Choose
              label="Platform"
              searchable={false}
              options={platformOptions}
              value={platform}
              onChange={(v) => v && setPlatform(v)}
            />
            <Choose
              label="Format"
              searchable={false}
              options={STRUCTURE_OPTIONS}
              value={structure}
              onChange={(v) => v && setStructure(v)}
            />
            <Choose
              label="Media"
              searchable={false}
              options={ASSET_OPTIONS}
              value={assetMode}
              onChange={(v) => v && setAssetMode(v)}
            />
          </div>

          <Textarea
            label="Post draft"
            rows={5}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
          />

          {/* Compact Generated Structure / Asset Preview */}
          {structure === "carousel" && mixed.slides && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {mixed.slides.map((s, idx) => (
                <div
                  key={s.title}
                  className="p-2.5 rounded-(--b-radius) space-y-1"
                  style={{ background: "var(--b-cement-100)" }}
                >
                  <div
                    className="text-[10px] font-medium tabular-nums"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    Slide {idx + 1}
                  </div>
                  <div
                    className="text-xs font-medium line-clamp-2"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {s.title}
                  </div>
                </div>
              ))}
            </div>
          )}

          {assetMode === "shoot" && mixed.asset?.cue && (
            <div
              className="px-3 py-2.5 rounded-(--b-radius) flex items-center gap-2 text-xs"
              style={{
                background: "var(--b-cement-100)",
                border: "1px dashed var(--b-line-input)",
              }}
            >
              <FaIcon
                name="video"
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: "var(--b-blueprint)" }}
              />
              <span style={{ color: "var(--b-pitch)" }}>{mixed.asset.cue}</span>
            </div>
          )}

          {/* First Comment Toggle */}
          <div
            className="px-3 py-2.5 rounded-(--b-radius) space-y-2"
            style={{ background: "var(--b-cement-100)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-medium"
                style={{ color: "var(--b-pitch)" }}
              >
                + 1st comment link
              </span>
              <Switch
                checked={firstCommentOn}
                onChange={setFirstCommentOn}
                aria-label="Include first comment link"
              />
            </div>
            {firstCommentOn && (
              <Input
                value={firstComment}
                onChange={(e) => setFirstComment(e.target.value)}
                placeholder={`https://${hub.domain}/demo`}
              />
            )}
          </div>
        </div>

        {/* Bottom Dispatch Bar */}
        <div
          className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0"
          style={{ borderTop: "1px solid var(--b-line-card)" }}
        >
          <Choose
            searchable={false}
            className="w-48"
            options={SCHEDULE_OPTIONS}
            value={scheduleSlot}
            onChange={(v) => v && setScheduleSlot(v)}
          />
          <Btn
            severity="bolster"
            size="md"
            icon="send"
            disabled={!draftText.trim()}
            action={dispatchPost}
          >
            {personId === "brand"
              ? `Publish to ${hub.brandHandle}`
              : `Send to ${targetEntry?.name?.split(" ")[0] || personId}`}
          </Btn>
        </div>
      </section>

      {repurposeOpen && (
        <RepurposeDialog
          hubId={hub.id}
          onClose={() => setRepurposeOpen(false)}
        />
      )}
    </div>
  );
}

function RepurposeDialog({
  hubId,
  onClose,
}: {
  hubId: string;
  onClose: () => void;
}) {
  const [kind, setKind] = useState("PR");
  const [rawInput, setRawInput] = useState(
    "PR #512: Added interactive fixture upgrade toggles + instant Stripe deposit right inside contractor quote links.",
  );

  const run = async () => {
    if (!rawInput.trim()) return;
    await socialApi.repurposeInput(hubId, {
      kind,
      input: rawInput.trim(),
    });
    onClose();
  };

  return (
    <HqDialog
      title="Repurpose into 3 staggered posts"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            icon="sparkles"
            disabled={!rawInput.trim()}
            action={run}
          >
            Generate &amp; queue 3 posts
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <Choose
          label="Source"
          searchable={false}
          options={REPURPOSE_KINDS}
          value={kind}
          onChange={(v) => v && setKind(v)}
        />
        <Textarea
          label="Notes, PR link, or transcript"
          rows={5}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder="Paste a PR summary, Loom URL, call clip, or rough voice notes…"
        />
      </div>
    </HqDialog>
  );
}
