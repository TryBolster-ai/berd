import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { copyToClipboard } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Badge, Btn, Checkbox, Choose, Input } from "../ui";
import {
  AD_PLATFORMS,
  type AdCreative,
  type AdPlatformId,
  type CreativeHook,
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

/**
 * 9.5/10 Visual-First Creative Studio:
 * Left: real video/image uploader & player + overlaid retention drop-off curve + click-to-pin timecode comments.
 * Right: compact 3-tab drawer ([Hooks | Shots | Bulk launch]) with 1-click AI generation and zero scrolling sprawl.
 */
export function CreativeStudioModal({
  hub,
  creative,
  onClose,
}: {
  hub: MarketingHub;
  creative: AdCreative | null;
  onClose: () => void;
}) {
  const openSidePanel = useBolsterHqStore((s) => s.openSidePanel);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const isNew = !creative;

  const [rightTab, setRightTab] = useState<"hooks" | "shots" | "launch">(
    "hooks",
  );
  const [title, setTitle] = useState(creative?.title ?? "");
  const [stage, setStage] = useState<CreativeStage>(creative?.stage ?? "brief");
  const [format, setFormat] = useState(creative?.format ?? "UGC Video");
  const [productionMode, setProductionMode] = useState<"ugc" | "ai">(
    creative?.productionMode ?? "ugc",
  );
  const [angle, setAngle] = useState(creative?.angle ?? "");
  const [creator, setCreator] = useState(creative?.creator ?? "Unassigned");
  const [landingUrl, setLandingUrl] = useState(
    creative?.landingUrl ?? `https://${hub.domain}/demo`,
  );
  const [ratios, setRatios] = useState<string[]>(
    creative?.ratios ?? ["9:16", "4:5"],
  );
  const [platforms, setPlatforms] = useState<AdPlatformId[]>(
    creative?.platforms ?? ["meta", "tiktok"],
  );
  const [hooks, setHooks] = useState<CreativeHook[]>(
    creative?.hooks ?? [
      {
        id: "h-1",
        label: "Hook A",
        visual: "",
        line: "",
        overlay: "",
        hookRate: 0,
      },
    ],
  );
  const [shots, setShots] = useState<CreativeShot[]>(
    creative?.shots ?? [
      {
        id: "s-1",
        timecode: "0:00–0:03",
        visual: "Film 3 opening hooks back-to-back",
        notes: "",
        done: false,
      },
      {
        id: "s-2",
        timecode: "0:03–0:18",
        visual: "Product proof + outcome",
        notes: "",
        done: false,
      },
    ],
  );

  // Sync hooks/ratios if AI generator updates the live creative from the server
  useEffect(() => {
    if (creative?.hooks) setHooks(creative.hooks);
    if (creative?.ratios) setRatios(creative.ratios);
  }, [creative?.hooks, creative?.ratios]);

  // Scrubber & timecode comment state
  const durationSec = creative?.media?.durationSec || 30;
  const [playheadSec, setPlayheadSec] = useState(3);
  const [commentDraft, setCommentDraft] = useState("");
  const [uploading, setUploading] = useState(false);

  // Bulk launch state
  const [dailyBudgetUsd, setDailyBudgetUsd] = useState("150");
  const [audience, setAudience] = useState("Broad US remodelers & GCs");
  const [bidStrategy, setBidStrategy] = useState("Lowest cost (auto)");

  const totalBulkAds =
    Math.max(1, hooks.length) *
    Math.max(1, ratios.length) *
    Math.max(1, platforms.length);
  const totalBulkBudget = (Number(dailyBudgetUsd) || 150) * platforms.length;

  const utmPreview = useMemo(() => {
    const base = landingUrl.trim() || `https://${hub.domain}/demo`;
    const sep = base.includes("?") ? "&" : "?";
    const src = platforms[0] ?? "meta";
    const code = (creative?.code ?? "ad-new").toLowerCase();
    return `${base}${sep}utm_source=${src}&utm_medium=paid&utm_content=${code}_${(ratios[0] ?? "9:16").replace(":", "x")}`;
  }, [creative?.code, hub.domain, landingUrl, platforms, ratios]);

  const retention = creative?.retention ?? [
    { sec: 0, pct: 100 },
    { sec: 3, pct: 38 },
    { sec: 10, pct: 30 },
    { sec: 15, pct: 24 },
    { sec: 30, pct: 15 },
  ];
  const comments = creative?.comments ?? [];

  const toggleRatio = (r: string) =>
    setRatios((prev) =>
      prev.includes(r)
        ? prev.length > 1
          ? prev.filter((x) => x !== r)
          : prev
        : [...prev, r],
    );

  const togglePlatform = (p: AdPlatformId) =>
    setPlatforms((prev) =>
      prev.includes(p)
        ? prev.length > 1
          ? prev.filter((x) => x !== p)
          : prev
        : [...prev, p],
    );

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(durationSec, Math.round(sec)));
    setPlayheadSec(clamped);
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
  };

  const handleFilePicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !creative) return;
    if (file.size > 18 * 1024 * 1024) {
      toast.error("Keep media files under 18 MB");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Read failed"));
        reader.readAsDataURL(file);
      });
      const b64 = dataUrl.split(",")[1] ?? "";
      await marketingApi.uploadCreativeMedia(hub.id, creative.id, {
        filename: file.name,
        mimeType: file.type || "video/mp4",
        dataBase64: b64,
        durationSec: file.type.startsWith("video/") ? 28 : 0,
      });
    } catch {
      toast.error("Could not upload file");
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast.error("Enter a title");
      return;
    }
    const payload: Partial<AdCreative> = {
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
    };
    if (isNew) {
      await marketingApi.createCreative(hub.id, payload);
      toast.success("Added to Factory");
    } else {
      await marketingApi.updateCreative(hub.id, creative.id, payload);
      toast.success(`Saved ${creative.code}`);
    }
    onClose();
  };

  const shareUrl = creative?.shareToken
    ? resolveMarketingPublicUrl(
        `/api/v1/marketing/public/creative/${encodeURIComponent(creative.shareToken)}`,
      )
    : "";

  return (
    <HqDialog
      title={isNew ? "New ad" : `${creative.code} · ${creative.title}`}
      wide
      onClose={onClose}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {!isNew && shareUrl && (
              <Btn
                size="sm"
                severity="secondary"
                onClick={() => {
                  void copyToClipboard(shareUrl);
                  toast.success("Copied zero-login creator upload link");
                }}
              >
                <FaIcon name="link" className="w-3 h-3" />
                Share brief
              </Btn>
            )}
            {!isNew && (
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
            )}
            <Btn
              size="sm"
              severity="secondary"
              onClick={() => {
                openSidePanel("design");
                onClose();
              }}
            >
              Design Canvas
            </Btn>
            {!isNew && (
              <Btn
                size="sm"
                severity="secondary"
                action={async () => {
                  await marketingApi.iterateCreative(
                    hub.id,
                    creative.id,
                    "hook_swap",
                  );
                  onClose();
                }}
              >
                Clone v2
              </Btn>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Btn severity="tertiary-borderless" onClick={onClose}>
              Cancel
            </Btn>
            <Btn severity="bolster" action={handleSave}>
              {isNew ? "Create" : "Save"}
            </Btn>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 max-h-[72vh] overflow-y-auto b-scroll pr-1">
        {/* LEFT COLUMN: Visual Media Stage + Retention Curve + Timecode Comments */}
        <div className="lg:col-span-6 space-y-3">
          {/* Media Player / Dropzone */}
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*"
            className="hidden"
            onChange={(e) => void handleFilePicked(e)}
          />

          <div
            className="rounded-(--b-radius-card) overflow-hidden"
            style={{
              background: "var(--b-cement-100)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            {creative?.media?.url ? (
              <div className="relative bg-black">
                {creative.media.kind === "video" ? (
                  <video
                    ref={videoRef}
                    src={resolveMarketingPublicUrl(creative.media.url)}
                    controls
                    onTimeUpdate={(e) =>
                      setPlayheadSec(Math.round(e.currentTarget.currentTime))
                    }
                    className="w-full max-h-56 object-contain"
                  >
                    <track kind="captions" />
                  </video>
                ) : (
                  <img
                    src={resolveMarketingPublicUrl(creative.media.url)}
                    alt={creative.title}
                    className="w-full max-h-56 object-contain"
                  />
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute top-2 right-2 px-2 py-1 rounded-(--b-radius-control) text-[11px] font-medium"
                  style={{ background: "rgba(18,16,17,0.78)", color: "#fff" }}
                >
                  Replace
                </button>
              </div>
            ) : (
              <div className="p-4 flex flex-col items-center justify-center text-center min-h-40 gap-2.5">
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
                  className="text-sm font-medium max-w-xs"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {hooks[0]?.overlay ||
                    hooks[0]?.line ||
                    title ||
                    "Untitled creative"}
                </div>
                {!isNew && (
                  <Btn
                    size="sm"
                    severity="secondary"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <FaIcon name="upload" className="w-3 h-3" />
                    {uploading ? "Uploading…" : "Upload MP4 / PNG"}
                  </Btn>
                )}
              </div>
            )}

            {/* Retention Drop-off Curve + Timecode Scrubber */}
            {!isNew && (
              <div
                className="px-3 pt-2.5 pb-3 space-y-2"
                style={{ borderTop: "1px solid var(--b-line-card)" }}
              >
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span
                    className="font-medium"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    Retention curve
                  </span>
                  <div
                    className="flex items-center gap-2.5"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    <span>Hook {creative.metrics.hookRate || 0}%</span>
                    <span>Hold {creative.metrics.holdRate || 0}%</span>
                    <span
                      className="font-medium"
                      style={{ color: "var(--b-blueprint-400)" }}
                    >
                      {fmtSec(playheadSec)} / {fmtSec(durationSec)}
                    </span>
                  </div>
                </div>

                {/* Clickable SVG Retention Graph with Timecode Pins */}
                {(() => {
                  const W = 360;
                  const H = 64;
                  const toX = (s: number) =>
                    4 +
                    (Math.min(durationSec, Math.max(0, s)) / durationSec) *
                      (W - 8);
                  const toY = (pct: number) =>
                    H - 6 - (Math.min(100, Math.max(0, pct)) / 100) * (H - 14);
                  const linePts = retention
                    .map(
                      (pt) =>
                        `${toX(pt.sec).toFixed(1)},${toY(pt.pct).toFixed(1)}`,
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
                        className="w-full h-16"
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
                        {/* Playhead */}
                        <line
                          x1={phX}
                          y1={4}
                          x2={phX}
                          y2={H - 4}
                          stroke="var(--b-bolster)"
                          strokeWidth="1.5"
                        />
                        {/* Comment pins */}
                        {comments.map((cm) => (
                          <circle
                            key={cm.id}
                            cx={toX(cm.sec)}
                            cy={H - 10}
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

                {/* Timecode Pin Input + Pins */}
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
                  <Input
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    placeholder={`Pin note at ${fmtSec(playheadSec)}…`}
                    className="flex-1"
                  />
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
                  <div className="space-y-1 max-h-24 overflow-y-auto b-scroll">
                    {comments.map((cm) => (
                      <div
                        key={cm.id}
                        className="flex items-center gap-2 text-xs px-2 py-1 rounded-(--b-radius-control)"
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
                            textDecoration: cm.resolved
                              ? "line-through"
                              : "none",
                          }}
                        >
                          {cm.text}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Compact Metadata Grid */}
          <div className="grid grid-cols-2 gap-2">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ad title"
              className="col-span-2"
            />
            <Choose
              value={stage}
              onChange={(v) => setStage(v as CreativeStage)}
              options={STAGE_OPTIONS}
            />
            <Choose
              value={format}
              onChange={(v) => setFormat(String(v))}
              options={FORMAT_OPTIONS}
            />
            <Input
              value={angle}
              onChange={(e) => setAngle(e.target.value)}
              placeholder="Core angle"
            />
            <Input
              value={creator}
              onChange={(e) => setCreator(e.target.value)}
              placeholder="Creator / owner"
            />
          </div>

          {/* Ratios + UGC/AI + Networks */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1">
              {(["ugc", "ai"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setProductionMode(m)}
                  className="px-2.5 py-1 rounded-full font-medium transition"
                  style={
                    productionMode === m
                      ? {
                          background: "var(--b-pitch)",
                          color: "var(--b-white)",
                        }
                      : {
                          background: "var(--b-cement-100)",
                          color: "var(--b-pitch-600)",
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
                            background: "var(--b-cement-100)",
                            color: "var(--b-pitch-600)",
                          }
                    }
                  >
                    {p.short}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Focused 3-Mode Panel [Hooks | Shots | Bulk launch] */}
        <div className="lg:col-span-6 space-y-3">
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
                  onClick={() => setRightTab(id)}
                  className="px-3 py-1 rounded-full text-xs font-medium transition"
                  style={
                    rightTab === id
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

            {rightTab === "hooks" && (
              <Btn
                size="sm"
                severity="secondary"
                icon="plus"
                onClick={() =>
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
                  ])
                }
              >
                Hook
              </Btn>
            )}
            {rightTab === "shots" && (
              <Btn
                size="sm"
                severity="secondary"
                icon="plus"
                onClick={() =>
                  setShots((prev) => [
                    ...prev,
                    {
                      id: `s-${Date.now().toString(36)}`,
                      timecode: `0:${String(prev.length * 8).padStart(2, "0")}`,
                      visual: "",
                      notes: "",
                      done: false,
                    },
                  ])
                }
              >
                Shot
              </Btn>
            )}
          </div>

          {/* Hooks Panel */}
          {rightTab === "hooks" && (
            <div className="space-y-2">
              {hooks.map((h) => (
                <div
                  key={h.id}
                  className="rounded-(--b-radius) p-2.5 space-y-1.5"
                  style={{
                    background: "var(--b-cement-100)",
                    border: "1px solid var(--b-line-card)",
                  }}
                >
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
                    onChange={(e) =>
                      setHooks((prev) =>
                        prev.map((item) =>
                          item.id === h.id
                            ? { ...item, line: e.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="Opening 0–3s spoken line"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      value={h.visual}
                      onChange={(e) =>
                        setHooks((prev) =>
                          prev.map((item) =>
                            item.id === h.id
                              ? { ...item, visual: e.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder="Visual action"
                    />
                    <Input
                      value={h.overlay}
                      onChange={(e) =>
                        setHooks((prev) =>
                          prev.map((item) =>
                            item.id === h.id
                              ? { ...item, overlay: e.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder="On-screen caption"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Shots Panel */}
          {rightTab === "shots" && (
            <div className="space-y-2">
              {shots.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center gap-2 rounded-(--b-radius) px-2.5 py-2"
                  style={{
                    background: "var(--b-cement-100)",
                    border: "1px solid var(--b-line-card)",
                  }}
                >
                  <Checkbox
                    checked={s.done}
                    onChange={(checked) =>
                      setShots((prev) =>
                        prev.map((item) =>
                          item.id === s.id ? { ...item, done: checked } : item,
                        ),
                      )
                    }
                  />
                  <Input
                    value={s.timecode}
                    onChange={(e) =>
                      setShots((prev) =>
                        prev.map((item) =>
                          item.id === s.id
                            ? { ...item, timecode: e.target.value }
                            : item,
                        ),
                      )
                    }
                    className="w-24 shrink-0"
                  />
                  <Input
                    value={s.visual}
                    onChange={(e) =>
                      setShots((prev) =>
                        prev.map((item) =>
                          item.id === s.id
                            ? { ...item, visual: e.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="Shot visual"
                    className="flex-1"
                  />
                </div>
              ))}
            </div>
          )}

          {/* AdManage-Style Bulk Launch Panel */}
          {rightTab === "launch" && (
            <div
              className="rounded-(--b-radius-card) p-3.5 space-y-3"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-line-card)",
              }}
            >
              <div className="flex items-center justify-between text-xs">
                <span
                  className="font-medium tabular-nums"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {hooks.length} hooks × {ratios.length} ratios ×{" "}
                  {platforms.length} networks
                </span>
                <Badge tone="brand">{totalBulkAds} ads</Badge>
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
                  onChange={(e) => setLandingUrl(e.target.value)}
                  placeholder="Landing URL"
                />
              </div>

              <div
                className="px-2.5 py-2 rounded-(--b-radius-control) flex items-center justify-between gap-2 text-[11px]"
                style={{ background: "var(--b-white)" }}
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
                {!isNew && (
                  <Btn
                    size="sm"
                    severity="bolster"
                    action={async () => {
                      await marketingApi.bulkLaunchCreative(
                        hub.id,
                        creative.id,
                        {
                          platforms,
                          ratios,
                          dailyBudgetUsd: Number(dailyBudgetUsd) || 150,
                          audience,
                          bidStrategy,
                        },
                      );
                      onClose();
                    }}
                  >
                    Launch {totalBulkAds} ads
                  </Btn>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </HqDialog>
  );
}
