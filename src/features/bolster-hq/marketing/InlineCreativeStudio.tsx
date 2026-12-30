import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "../components/FaIcon";
import { copyToClipboard } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Badge, Btn, Checkbox, Choose, Input } from "../ui";
import {
  AD_PLATFORMS,
  type AdCreative,
  type AdPlatformId,
  type AiMediaProviderId,
  type CreativeHook,
  type CreativeMedia,
  type CreativeShot,
  type CreativeStage,
  type MarketingHub,
} from "./types";
import { marketingApi, resolveMarketingPublicUrl } from "./useMarketing";

const STAGE_OPTIONS: Array<{ value: CreativeStage; label: string }> = [
  { value: "brief", label: "Brief" },
  { value: "script", label: "Script" },
  { value: "produce", label: "Produce" },
  { value: "edit", label: "Edit" },
  { value: "qa", label: "QA" },
  { value: "live", label: "Live" },
  { value: "winner", label: "Winner" },
  { value: "killed", label: "Killed" },
];

const FORMAT_OPTIONS = [
  { value: "UGC Video", label: "UGC Video" },
  { value: "Founder Talking Head", label: "Founder Talking Head" },
  { value: "Product Demo", label: "Product Demo" },
  { value: "Static Carousel", label: "Static Carousel" },
  { value: "Search RSA", label: "Search RSA" },
  { value: "Sponsored Post", label: "Sponsored Post" },
];

const ALL_RATIOS = ["9:16", "4:5", "1:1", "16:9"] as const;

const fmtSec = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function nextApprovalStage(stage: CreativeStage): CreativeStage | null {
  if (stage === "brief" || stage === "script") return "produce";
  if (stage === "produce" || stage === "edit" || stage === "qa") return "live";
  if (stage === "live") return "winner";
  return null;
}

/**
 * Always-live Inline Creative Studio (right pane of the Linear-style Factory split).
 * Zero modal bounce: click any ad on the left rail to scrub media/retention, pin timecode
 * feedback, rank hooks, check shots, or bulk-launch auto-named variants immediately.
 */
export function InlineCreativeStudio({
  hub,
  creative,
}: {
  hub: MarketingHub;
  creative: AdCreative;
}) {
  const openSidePanel = useBolsterHqStore((s) => s.openSidePanel);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [subTab, setSubTab] = useState<"hooks" | "shots" | "launch">("hooks");
  const [title, setTitle] = useState(creative.title);
  const [stage, setStage] = useState<CreativeStage>(creative.stage);
  const [format, setFormat] = useState(creative.format);
  const [productionMode, setProductionMode] = useState<"ugc" | "ai">(
    creative.productionMode,
  );
  const [angle, setAngle] = useState(creative.angle);
  const [creator, setCreator] = useState(creative.creator);
  const [landingUrl, setLandingUrl] = useState(
    creative.landingUrl || `https://${hub.domain}/demo`,
  );
  const [ratios, setRatios] = useState<string[]>(creative.ratios);
  const [platforms, setPlatforms] = useState<AdPlatformId[]>(
    creative.platforms,
  );
  const [hooks, setHooks] = useState<CreativeHook[]>(creative.hooks);
  const [shots, setShots] = useState<CreativeShot[]>(creative.shots);
  const [dirty, setDirty] = useState(false);

  // Scrubber, multi-take assets & timecode pin state
  const durationSec = creative.media?.durationSec || 30;
  const [playheadSec, setPlayheadSec] = useState(3);
  const [commentDraft, setCommentDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [activeAssetUrl, setActiveAssetUrl] = useState<string | null>(
    creative.media?.url ?? null,
  );

  const allAssets = useMemo<CreativeMedia[]>(() => {
    const list: CreativeMedia[] = [];
    const seen = new Set<string>();
    const push = (item?: CreativeMedia | null) => {
      if (!item?.url || seen.has(item.url)) return;
      seen.add(item.url);
      list.push(item);
    };
    push(creative.media);
    for (const a of creative.assets ?? []) push(a);
    return list;
  }, [creative.assets, creative.media]);

  const displayMedia = useMemo<CreativeMedia | null>(
    () =>
      allAssets.find((a) => a.url === activeAssetUrl) ??
      creative.media ??
      allAssets[0] ??
      null,
    [allAssets, activeAssetUrl, creative.media],
  );

  // Bulk launch state
  const [dailyBudgetUsd, setDailyBudgetUsd] = useState("150");
  const [audience, setAudience] = useState("Broad US remodelers & GCs");
  const [bidStrategy, setBidStrategy] = useState("Lowest cost (auto)");

  // Reset local editor state whenever the user selects a different creative or server updates it
  useEffect(() => {
    setTitle(creative.title);
    setStage(creative.stage);
    setFormat(creative.format);
    setProductionMode(creative.productionMode);
    setAngle(creative.angle);
    setCreator(creative.creator);
    setLandingUrl(creative.landingUrl || `https://${hub.domain}/demo`);
    setRatios(creative.ratios);
    setPlatforms(creative.platforms);
    setHooks(creative.hooks);
    setShots(creative.shots);
    setPlayheadSec(3);
    setActiveAssetUrl(creative.media?.url ?? null);
    setDirty(false);
  }, [creative, hub.domain]);

  const mark =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
    };

  const totalBulkAds =
    Math.max(1, hooks.length) *
    Math.max(1, ratios.length) *
    Math.max(1, platforms.length);
  const totalBulkBudget = (Number(dailyBudgetUsd) || 150) * platforms.length;

  const autoTaxonomy = useMemo(() => {
    const ym = new Date().toISOString().slice(0, 7).replace("-", "");
    const creatorSlug =
      creator.replace(/[^a-zA-Z0-9]+/g, "").slice(0, 10) || "Team";
    const r = (ratios[0] ?? "9:16").replace(":", "x");
    return `${ym}_${creative.code.replace(/[^a-zA-Z0-9]/g, "")}_H1_${creatorSlug}_${r}`;
  }, [creative.code, creator, ratios]);

  const utmPreview = useMemo(() => {
    const base = landingUrl.trim() || `https://${hub.domain}/demo`;
    const sep = base.includes("?") ? "&" : "?";
    const src = platforms[0] ?? "meta";
    return `${base}${sep}utm_source=${src}&utm_medium=paid&utm_content=${autoTaxonomy.toLowerCase()}`;
  }, [autoTaxonomy, hub.domain, landingUrl, platforms]);

  const retention = creative.retention ?? [
    { sec: 0, pct: 100 },
    { sec: 3, pct: Math.round(creative.metrics.hookRate || 36) },
    { sec: 10, pct: 28 },
    { sec: 15, pct: 22 },
    { sec: 30, pct: 14 },
  ];
  const comments = creative.comments ?? [];

  // Rank hooks highest-converting first for instant Hook Leaderboard readability
  const sortedHooks = useMemo(
    () => [...hooks].sort((a, b) => (b.hookRate || 0) - (a.hookRate || 0)),
    [hooks],
  );

  const toggleRatio = (r: string) => {
    setDirty(true);
    setRatios((prev) =>
      prev.includes(r)
        ? prev.length > 1
          ? prev.filter((x) => x !== r)
          : prev
        : [...prev, r],
    );
  };

  const togglePlatform = (p: AdPlatformId) => {
    setDirty(true);
    setPlatforms((prev) =>
      prev.includes(p)
        ? prev.length > 1
          ? prev.filter((x) => x !== p)
          : prev
        : [...prev, p],
    );
  };

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(durationSec, Math.round(sec)));
    setPlayheadSec(clamped);
    if (videoRef.current) videoRef.current.currentTime = clamped;
  };

  const handleFilePicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    const oversized = picked.find((f) => f.size > 18 * 1024 * 1024);
    if (oversized) {
      toast.error(`Keep media files under 18 MB (${oversized.name})`);
      return;
    }
    setUploading(true);
    try {
      const encoded = await Promise.all(
        picked.map(async (file, idx) => {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(new Error("Read failed"));
            reader.readAsDataURL(file);
          });
          return {
            filename: file.name,
            mimeType: file.type || "video/mp4",
            dataBase64: dataUrl.split(",")[1] ?? "",
            durationSec: file.type.startsWith("video/") ? 28 : 0,
            role: idx === 0 ? "hook" : "cut",
          };
        }),
      );
      const uploaded = await marketingApi.uploadCreativeMedia(
        hub.id,
        creative.id,
        encoded.length > 1 ? { files: encoded } : encoded[0],
      );
      if (uploaded?.url) setActiveAssetUrl(uploaded.url);
    } catch {
      toast.error("Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleAiRender = async (provider: AiMediaProviderId) => {
    const res = await marketingApi.generateMediaAsset(hub.id, creative.id, {
      provider,
      ratio: ratios[0] ?? "9:16",
    });
    if (res?.asset?.url) setActiveAssetUrl(res.asset.url);
  };

  const handleSave = async () => {
    if (!title.trim()) return;
    await marketingApi.updateCreative(hub.id, creative.id, {
      title: title.trim(),
      stage,
      format,
      productionMode,
      angle: angle.trim(),
      creator: creator.trim() || "Unassigned",
      landingUrl: landingUrl.trim(),
      ratios,
      platforms,
      hooks,
      shots,
    });
    setDirty(false);
    toast.success(`Saved ${creative.code}`);
  };

  const nextStage = nextApprovalStage(stage);
  const shareUrl = creative.shareToken
    ? resolveMarketingPublicUrl(
        `/api/v1/marketing/public/creative/${encodeURIComponent(creative.shareToken)}`,
      )
    : "";

  return (
    <div className="flex-1 min-w-0 h-full overflow-y-auto b-scroll">
      <div className="p-4 sm:p-5 space-y-4 max-w-4xl">
        {/* Sticky Studio Header */}
        <div
          className="pb-3 flex flex-wrap items-center justify-between gap-2.5"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div className="flex-1 min-w-52 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                className="font-medium tabular-nums"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {creative.code}
              </span>
              <Badge
                tone={
                  stage === "winner"
                    ? "success"
                    : stage === "killed"
                      ? "danger"
                      : stage === "live"
                        ? "info"
                        : "plain"
                }
              >
                {stage}
              </Badge>
              {creative.metrics.roas > 0 && (
                <Badge
                  tone={
                    creative.metrics.roas >= hub.targetRoas ? "success" : "warn"
                  }
                >
                  {creative.metrics.roas.toFixed(1)}x ROAS
                </Badge>
              )}
              <span
                className="text-[11px] tabular-nums"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {totalBulkAds} variants
              </span>
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => mark(setTitle)(e.target.value)}
              aria-label="Creative title"
              className="w-full bg-transparent text-base font-medium outline-none"
              style={{ color: "var(--b-pitch)" }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {shareUrl && (
              <Btn
                size="sm"
                severity="secondary"
                onClick={() => {
                  void copyToClipboard(shareUrl);
                  toast.success("Copied creator upload link");
                }}
              >
                <FaIcon name="link" className="w-3 h-3" />
                Share brief
              </Btn>
            )}
            <Btn
              size="sm"
              severity="secondary"
              action={() =>
                marketingApi.generateCreativeVariants(hub.id, creative.id)
              }
            >
              <FaIcon name="sparkles" className="w-3 h-3" />
              AI hooks
            </Btn>
            <Btn
              size="sm"
              severity="secondary"
              action={() =>
                marketingApi.iterateCreative(hub.id, creative.id, "hook_swap")
              }
            >
              Clone v2
            </Btn>
            {dirty ? (
              <Btn size="sm" severity="bolster" action={handleSave}>
                Save
              </Btn>
            ) : nextStage ? (
              <Btn
                size="sm"
                severity="info"
                action={() =>
                  marketingApi.updateCreative(hub.id, creative.id, {
                    stage: nextStage,
                  })
                }
              >
                {nextStage === "live"
                  ? "Approve → Live"
                  : nextStage === "winner"
                    ? "Promote winner"
                    : "Start production"}
              </Btn>
            ) : null}
          </div>
        </div>

        {/* Media Stage + Retention Curve + Timecode Pins */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,image/*"
          className="hidden"
          onChange={(e) => void handleFilePicked(e)}
        />

        <div
          className="rounded-(--b-radius-card) overflow-hidden"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          {displayMedia?.url ? (
            <div className="relative bg-black">
              {displayMedia.kind === "video" ? (
                <video
                  ref={videoRef}
                  src={resolveMarketingPublicUrl(displayMedia.url)}
                  controls
                  onTimeUpdate={(e) =>
                    setPlayheadSec(Math.round(e.currentTarget.currentTime))
                  }
                  className="w-full max-h-60 object-contain"
                >
                  <track kind="captions" />
                </video>
              ) : (
                <img
                  src={resolveMarketingPublicUrl(displayMedia.url)}
                  alt={creative.title}
                  className="w-full max-h-60 object-contain"
                />
              )}
              <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                {displayMedia.storage && (
                  <span
                    className="px-2 py-1 rounded-(--b-radius-control) text-[10px] font-medium uppercase"
                    style={{ background: "rgba(18,16,17,0.8)", color: "#fff" }}
                  >
                    {displayMedia.storage}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 rounded-(--b-radius-control) text-[11px] font-medium"
                  style={{ background: "rgba(18,16,17,0.8)", color: "#fff" }}
                >
                  Add takes
                </button>
              </div>
            </div>
          ) : (
            <div
              className="p-5 flex flex-col items-center justify-center text-center min-h-40 gap-2.5"
              style={{
                background:
                  "linear-gradient(150deg, rgba(43,107,255,0.14) 0%, var(--b-cement-100) 100%)",
              }}
            >
              <div className="flex items-center gap-1.5">
                {ratios.map((r) => (
                  <Badge key={r} tone="plain">
                    {r}
                  </Badge>
                ))}
                <Badge tone={productionMode === "ai" ? "info" : "plain"}>
                  {productionMode === "ai" ? "AI" : "UGC"}
                </Badge>
              </div>
              <div
                className="text-sm font-medium max-w-md"
                style={{ color: "var(--b-pitch)" }}
              >
                “{sortedHooks[0]?.overlay || sortedHooks[0]?.line || title}”
              </div>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <Btn
                  size="sm"
                  severity="secondary"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FaIcon name="upload" className="w-3 h-3" />
                  {uploading ? "Uploading…" : "Upload takes"}
                </Btn>
                <Btn
                  size="sm"
                  severity="secondary"
                  onClick={() => openSidePanel("design")}
                >
                  Design Canvas
                </Btn>
              </div>
            </div>
          )}

          {/* Direct AI Media Render Strip + Multi-Take Asset Strip */}
          <div
            className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{
              background: "var(--b-white)",
              borderTop: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="text-[11px] font-medium mr-0.5"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Render AI
              </span>
              {(
                [
                  ["nano_banana", "Nano Banana"],
                  ["veo", "Veo"],
                  ["heygen", "HeyGen"],
                ] as const
              ).map(([provider, label]) => (
                <Btn
                  key={provider}
                  size="sm"
                  severity="secondary"
                  action={() => handleAiRender(provider)}
                >
                  <FaIcon name="sparkles" className="w-3 h-3" />
                  {label}
                </Btn>
              ))}
            </div>

            {allAssets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {allAssets.map((asset, idx) => {
                  const selected = displayMedia?.url === asset.url;
                  return (
                    <button
                      key={asset.id || asset.url}
                      type="button"
                      onClick={() => setActiveAssetUrl(asset.url)}
                      className="px-2 py-0.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 transition max-w-44"
                      style={
                        selected
                          ? {
                              background: "var(--b-blueprint-400)",
                              color: "#fff",
                            }
                          : {
                              background: "var(--b-cement-100)",
                              color: "var(--b-pitch-600)",
                            }
                      }
                    >
                      <span className="truncate">
                        {asset.role ? `${asset.role} · ` : `Take ${idx + 1} · `}
                        {asset.filename}
                      </span>
                      {asset.storage && (
                        <span className="opacity-75 uppercase text-[10px]">
                          {asset.storage}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Retention Drop-Off Scrubber + Timecode Pins */}
          <div
            className="px-4 py-3 space-y-2.5"
            style={{
              background: "var(--b-cement-100)",
              borderTop: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex items-center justify-between text-[11px] tabular-nums">
              <div className="flex items-center gap-3">
                <span
                  className="font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  Retention
                </span>
                <span style={{ color: "var(--b-pitch-500)" }}>
                  Hook {Math.round(creative.metrics.hookRate || 0)}%
                </span>
                <span style={{ color: "var(--b-pitch-500)" }}>
                  Hold {Math.round(creative.metrics.holdRate || 0)}%
                </span>
                {creative.metrics.spendUsd > 0 && (
                  <span style={{ color: "var(--b-pitch-500)" }}>
                    Spend ${creative.metrics.spendUsd.toLocaleString()}
                  </span>
                )}
              </div>
              <span
                className="font-medium"
                style={{ color: "var(--b-blueprint-400)" }}
              >
                {fmtSec(playheadSec)} / {fmtSec(durationSec)}
              </span>
            </div>

            {(() => {
              const W = 560;
              const H = 56;
              const toX = (s: number) =>
                4 +
                (Math.min(durationSec, Math.max(0, s)) / durationSec) * (W - 8);
              const toY = (pct: number) =>
                H - 6 - (Math.min(100, Math.max(0, pct)) / 100) * (H - 12);
              const linePts = retention
                .map(
                  (pt) => `${toX(pt.sec).toFixed(1)},${toY(pt.pct).toFixed(1)}`,
                )
                .join(" ");
              const areaPts = `${toX(0)},${H - 6} ${linePts} ${toX(durationSec)},${H - 6}`;
              const phX = toX(playheadSec);

              return (
                <button
                  type="button"
                  aria-label="Scrub video retention timeline"
                  className="block w-full cursor-pointer select-none outline-none"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const frac = (e.clientX - rect.left) / rect.width;
                    seekTo(frac * durationSec);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") {
                      e.preventDefault();
                      seekTo(playheadSec + 1);
                    } else if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      seekTo(playheadSec - 1);
                    }
                  }}
                >
                  <svg
                    viewBox={`0 0 ${W} ${H}`}
                    className="w-full h-14"
                    aria-hidden="true"
                  >
                    <polygon
                      points={areaPts}
                      fill="var(--b-blueprint-400)"
                      fillOpacity="0.16"
                    />
                    <polyline
                      points={linePts}
                      fill="none"
                      stroke="var(--b-blueprint-400)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <line
                      x1={phX}
                      y1={2}
                      x2={phX}
                      y2={H - 2}
                      stroke="var(--b-bolster)"
                      strokeWidth="1.5"
                    />
                    {comments.map((cm) => (
                      <circle
                        key={cm.id}
                        cx={toX(cm.sec)}
                        cy={H - 9}
                        r={4}
                        fill={cm.resolved ? "#16a34a" : "#fbff00"}
                        stroke="#141213"
                        strokeWidth="1"
                      >
                        <title>
                          {fmtSec(cm.sec)} · {cm.text}
                        </title>
                      </circle>
                    ))}
                  </svg>
                </button>
              );
            })()}

            <div className="flex items-center gap-1.5">
              <span
                className="px-2 py-1 rounded-(--b-radius-control) text-[11px] font-medium tabular-nums shrink-0"
                style={{
                  background: "var(--b-white)",
                  color: "var(--b-blueprint-400)",
                }}
              >
                {fmtSec(playheadSec)}
              </span>
              <div className="flex-1 min-w-0">
                <Input
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder={`Pin feedback at ${fmtSec(playheadSec)}…`}
                  className="w-full"
                />
              </div>
              <Btn
                size="sm"
                severity="secondary"
                disabled={!commentDraft.trim()}
                action={async () => {
                  await marketingApi.addComment(hub.id, creative.id, {
                    sec: playheadSec,
                    text: commentDraft.trim(),
                  });
                  setCommentDraft("");
                }}
              >
                Pin
              </Btn>
            </div>

            {comments.length > 0 && (
              <div className="space-y-1">
                {comments.map((cm) => (
                  <div
                    key={cm.id}
                    className="flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-(--b-radius-control)"
                    style={{ background: "var(--b-white)" }}
                  >
                    <Checkbox
                      checked={cm.resolved}
                      onChange={(checked) =>
                        void marketingApi.toggleCommentResolved(
                          hub.id,
                          creative.id,
                          cm.id,
                          checked,
                        )
                      }
                    />
                    <button
                      type="button"
                      onClick={() => seekTo(cm.sec)}
                      className="text-[11px] font-medium tabular-nums shrink-0"
                      style={{ color: "var(--b-blueprint-400)" }}
                    >
                      {fmtSec(cm.sec)}
                    </button>
                    <span
                      className="truncate flex-1"
                      style={{
                        color: cm.resolved
                          ? "var(--b-pitch-500)"
                          : "var(--b-pitch)",
                        textDecoration: cm.resolved ? "line-through" : "none",
                      }}
                    >
                      {cm.text}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Compact Controls Row: Stage · Format · Creator · Ratios · Networks */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Choose
            value={stage}
            onChange={(v) => mark(setStage)(v as CreativeStage)}
            options={STAGE_OPTIONS}
          />
          <Choose
            value={format}
            onChange={(v) => mark(setFormat)(String(v))}
            options={FORMAT_OPTIONS}
          />
          <Input
            value={creator}
            onChange={(e) => mark(setCreator)(e.target.value)}
            placeholder="Creator / pipeline"
          />
          <Input
            value={angle}
            onChange={(e) => mark(setAngle)(e.target.value)}
            placeholder="Core angle"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            {(["ugc", "ai"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => mark(setProductionMode)(m)}
                className="px-2.5 py-1 rounded-full font-medium transition"
                style={
                  productionMode === m
                    ? { background: "var(--b-pitch)", color: "var(--b-white)" }
                    : {
                        background: "var(--b-white)",
                        color: "var(--b-pitch-600)",
                        border: "1px solid var(--b-line-card)",
                      }
                }
              >
                {m === "ugc" ? "UGC" : "AI"}
              </button>
            ))}
            {ALL_RATIOS.map((r) => {
              const on = ratios.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggleRatio(r)}
                  className="px-2 py-1 rounded-full font-medium tabular-nums transition"
                  style={
                    on
                      ? { background: "var(--b-blueprint-400)", color: "#fff" }
                      : {
                          background: "var(--b-white)",
                          color: "var(--b-pitch-600)",
                          border: "1px solid var(--b-line-card)",
                        }
                  }
                >
                  {r}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {AD_PLATFORMS.slice(0, 6).map((p) => {
              const on = platforms.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => togglePlatform(p.id)}
                  className="px-2 py-1 rounded-full font-medium transition"
                  style={
                    on
                      ? { background: p.accent, color: "#fff" }
                      : {
                          background: "var(--b-white)",
                          color: "var(--b-pitch-600)",
                          border: "1px solid var(--b-line-card)",
                        }
                  }
                >
                  {p.short}
                </button>
              );
            })}
          </div>
        </div>

        {/* Modular Assembly Tabs: [Hooks Leaderboard | Shots | Bulk Launch] */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-2">
            <div
              className="inline-flex items-center p-0.5 rounded-full gap-0.5"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-line-card)",
              }}
            >
              {(
                [
                  ["hooks", `Hooks (${hooks.length})`],
                  [
                    "shots",
                    `Shots (${shots.filter((s) => s.done).length}/${shots.length})`,
                  ],
                  ["launch", `Bulk launch (${totalBulkAds})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className="px-3 py-1 rounded-full text-xs font-medium transition"
                  style={
                    subTab === id
                      ? {
                          background: "var(--b-white)",
                          color: "var(--b-pitch)",
                        }
                      : { color: "var(--b-pitch-600)" }
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            {subTab === "hooks" && (
              <Btn
                size="sm"
                severity="secondary"
                icon="plus"
                onClick={() => {
                  setDirty(true);
                  setHooks((prev) => [
                    ...prev,
                    {
                      id: `h-${Date.now().toString(36)}`,
                      label: `Hook ${String.fromCharCode(65 + prev.length)}`,
                      visual: "",
                      line: "",
                      overlay: "",
                      hookRate: 0,
                    },
                  ]);
                }}
              >
                Hook
              </Btn>
            )}
            {subTab === "shots" && (
              <Btn
                size="sm"
                severity="secondary"
                icon="plus"
                onClick={() => {
                  setDirty(true);
                  setShots((prev) => [
                    ...prev,
                    {
                      id: `s-${Date.now().toString(36)}`,
                      timecode: `0:${String(prev.length * 8).padStart(2, "0")}`,
                      visual: "",
                      notes: "",
                      done: false,
                    },
                  ]);
                }}
              >
                Shot
              </Btn>
            )}
          </div>

          {subTab === "hooks" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {sortedHooks.map((h) => (
                <div key={h.id} className="b-card p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {h.label}
                    </span>
                    {h.hookRate > 0 && (
                      <Badge tone={h.hookRate >= 28 ? "success" : "warn"}>
                        {h.hookRate.toFixed(1)}% hook
                      </Badge>
                    )}
                  </div>
                  <Input
                    value={h.line}
                    onChange={(e) => {
                      setDirty(true);
                      setHooks((prev) =>
                        prev.map((item) =>
                          item.id === h.id
                            ? { ...item, line: e.target.value }
                            : item,
                        ),
                      );
                    }}
                    placeholder="Opening 0–3s spoken line"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      value={h.visual}
                      onChange={(e) => {
                        setDirty(true);
                        setHooks((prev) =>
                          prev.map((item) =>
                            item.id === h.id
                              ? { ...item, visual: e.target.value }
                              : item,
                          ),
                        );
                      }}
                      placeholder="Visual action"
                    />
                    <Input
                      value={h.overlay}
                      onChange={(e) => {
                        setDirty(true);
                        setHooks((prev) =>
                          prev.map((item) =>
                            item.id === h.id
                              ? { ...item, overlay: e.target.value }
                              : item,
                          ),
                        );
                      }}
                      placeholder="On-screen caption"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === "shots" && (
            <div className="space-y-1.5">
              {shots.map((s) => (
                <div
                  key={s.id}
                  className="b-card px-3 py-2 flex items-center gap-2"
                >
                  <Checkbox
                    checked={s.done}
                    onChange={(checked) => {
                      setDirty(true);
                      setShots((prev) =>
                        prev.map((item) =>
                          item.id === s.id ? { ...item, done: checked } : item,
                        ),
                      );
                    }}
                  />
                  <Input
                    value={s.timecode}
                    onChange={(e) => {
                      setDirty(true);
                      setShots((prev) =>
                        prev.map((item) =>
                          item.id === s.id
                            ? { ...item, timecode: e.target.value }
                            : item,
                        ),
                      );
                    }}
                    className="w-24 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <Input
                      value={s.visual}
                      onChange={(e) => {
                        setDirty(true);
                        setShots((prev) =>
                          prev.map((item) =>
                            item.id === s.id
                              ? { ...item, visual: e.target.value }
                              : item,
                          ),
                        );
                      }}
                      placeholder="Shot visual"
                      className="w-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === "launch" && (
            <div className="b-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span
                  className="font-medium tabular-nums"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {hooks.length} hooks × {ratios.length} ratios ×{" "}
                  {platforms.length} networks
                </span>
                <div className="flex items-center gap-1.5">
                  <code
                    className="px-2 py-0.5 rounded text-[11px]"
                    style={{
                      background: "var(--b-cement-100)",
                      color: "var(--b-pitch-600)",
                      fontFamily: "var(--b-font-mono)",
                    }}
                  >
                    {autoTaxonomy}
                  </code>
                  <Badge tone="brand">{totalBulkAds} ads</Badge>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  placeholder="Audience"
                />
                <Input
                  value={bidStrategy}
                  onChange={(e) => setBidStrategy(e.target.value)}
                  placeholder="Bid strategy"
                />
                <Input
                  type="number"
                  value={dailyBudgetUsd}
                  onChange={(e) => setDailyBudgetUsd(e.target.value)}
                  placeholder="Daily $/network"
                />
                <Input
                  value={landingUrl}
                  onChange={(e) => mark(setLandingUrl)(e.target.value)}
                  placeholder="Landing URL"
                />
              </div>

              <div
                className="px-2.5 py-2 rounded-(--b-radius-control) flex items-center justify-between gap-2 text-[11px]"
                style={{ background: "var(--b-cement-100)" }}
              >
                <code
                  className="truncate"
                  style={{
                    color: "var(--b-pitch-600)",
                    fontFamily: "var(--b-font-mono)",
                  }}
                >
                  {utmPreview}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void copyToClipboard(utmPreview);
                    toast.success("Copied UTM");
                  }}
                  className="shrink-0 font-medium"
                  style={{ color: "var(--b-blueprint-400)" }}
                >
                  Copy
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span
                  className="text-xs tabular-nums"
                  style={{ color: "var(--b-pitch-600)" }}
                >
                  ${totalBulkBudget.toLocaleString()}/day total
                  {totalBulkBudget > hub.autoScaleLimitUsd
                    ? " · Routes to Needs you"
                    : ""}
                </span>
                <Btn
                  size="sm"
                  severity="bolster"
                  action={() =>
                    marketingApi.bulkLaunchCreative(hub.id, creative.id, {
                      platforms,
                      ratios,
                      dailyBudgetUsd: Number(dailyBudgetUsd) || 150,
                      audience,
                      bidStrategy,
                    })
                  }
                >
                  Launch {totalBulkAds} ads
                </Btn>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
