import { useMemo, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { Checkbox, Choose, Input } from "../../ui";
import { adsIn, isHiddenGem, isWornOut } from "../creatives";
import { counted, moneyIn, times } from "../format";
import { Chevron, QUIET, STRONG, SUNKEN } from "../parts";
import { type AdCreative, type MarketingHub, PLATFORM_BY_ID } from "../types";
import { publicUrl } from "../useMarketing";
import { GROUPS, sortByGroup } from "./groups";
import { useTriageKeys } from "./useTriageKeys";

const NOBODY = "Unassigned";

/** The ads by how far they are, to go through one after the other. */
export function CutList({
  hub,
  creatives,
  killed,
  openId,
  onOpen,
  selected,
  onSelect,
}: {
  hub: MarketingHub;
  creatives: AdCreative[];
  killed: AdCreative[];
  openId: string | null;
  onOpen: (id: string) => void;
  selected: string[];
  onSelect: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [creator, setCreator] = useState<string | null>(null);
  const [showKilled, setShowKilled] = useState(false);

  const creators = useMemo(
    () =>
      [...new Set(hub.creatives.map((c) => c.creator))]
        .filter((name) => name && name !== NOBODY)
        .map((name) => ({ value: name, label: name })),
    [hub.creatives],
  );
  const words = search.trim().toLowerCase();
  const fits = (c: AdCreative) =>
    (!creator || c.creator === creator) &&
    `${c.code} ${c.title} ${c.angle} ${c.creator}`
      .toLowerCase()
      .includes(words);
  const shown = creatives.filter(fits);
  const shownKilled = killed.filter(fits);
  const { of } = sortByGroup(shown);
  useTriageKeys({ hub, creatives: shown, openId, onOpen });

  const row = (c: AdCreative) => (
    <CutRow
      key={c.id}
      creative={c}
      targetRoas={hub.targetRoas}
      open={openId === c.id}
      onOpen={() => onOpen(c.id)}
      selected={selected.includes(c.id)}
      selecting={selected.length > 0}
      onSelect={(on) =>
        onSelect(
          on ? [...selected, c.id] : selected.filter((id) => id !== c.id),
        )
      }
    />
  );

  return (
    <aside
      aria-label="Ads"
      className="w-full lg:w-[330px] xl:w-[360px] shrink-0 flex flex-col min-h-0 max-h-72 lg:max-h-none"
      style={{ ...SUNKEN, borderRight: "1px solid var(--b-line-card)" }}
    >
      <div
        className="p-2.5 flex items-center gap-1.5 shrink-0"
        style={{ borderBottom: "1px solid var(--b-line-card)" }}
      >
        <div className="flex-1 min-w-0">
          <Input
            type="search"
            aria-label="Search ads"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ads"
          />
        </div>
        {creators.length > 0 && (
          <Choose
            className="w-32 shrink-0"
            aria-label="Creator"
            placeholder="Everyone"
            clearable
            value={creator}
            onChange={setCreator}
            options={creators}
          />
        )}
      </div>

      <div className="flex-1 overflow-y-auto b-scroll p-2 space-y-3 pb-16">
        {GROUPS.map((g) => {
          const items = of.get(g.id) ?? [];
          return items.length ? (
            <section key={g.id} aria-label={g.label} className="space-y-0.5">
              <h3
                className="px-2 py-1 flex items-center justify-between text-[11px] font-medium"
                style={QUIET}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ background: g.dot }}
                  />
                  {g.label}
                </span>
                <span className="tabular-nums">{items.length}</span>
              </h3>
              {items.map(row)}
            </section>
          ) : null;
        })}
        {shownKilled.length > 0 && (
          <section aria-label="Killed" className="space-y-0.5">
            <button
              type="button"
              aria-expanded={showKilled}
              onClick={() => setShowKilled(!showKilled)}
              className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-medium"
              style={QUIET}
            >
              <span className="inline-flex items-center gap-1.5">
                <Chevron open={showKilled} />
                Killed ({shownKilled.length})
              </span>
              <span className="tabular-nums">
                {moneyIn(hub.currency)(
                  shownKilled.reduce((n, c) => n + c.metrics.spendUsd, 0),
                )}
              </span>
            </button>
            {showKilled && shownKilled.map(row)}
          </section>
        )}
        {!shown.length && !shownKilled.length && (
          <p className="px-2 py-4 text-xs text-center" style={QUIET}>
            Nothing found
          </p>
        )}
      </div>

      <div
        className="hidden lg:flex items-center justify-between px-3 py-1.5 text-[11px] shrink-0"
        style={{ ...QUIET, borderTop: "1px solid var(--b-line-card)" }}
      >
        <span>↑ ↓ go through</span>
        <span>A next stage</span>
        <span>X kill</span>
      </div>
    </aside>
  );
}

function CutRow({
  creative: c,
  targetRoas,
  open,
  onOpen,
  selected,
  selecting,
  onSelect,
}: {
  creative: AdCreative;
  targetRoas: number;
  open: boolean;
  onOpen: () => void;
  selected: boolean;
  selecting: boolean;
  onSelect: (on: boolean) => void;
}) {
  const ads = adsIn(c);
  const { roas, spendUsd, hookRate, holdRate } = c.metrics;
  return (
    <div
      className="group rounded-(--b-radius) px-2 py-1.5 flex items-center gap-2 transition"
      style={{
        background: open
          ? "var(--b-white)"
          : selected
            ? "var(--b-selected-bg)"
            : undefined,
        boxShadow: open ? "var(--b-shadow-sm)" : undefined,
      }}
    >
      <Checkbox
        aria-label={`Select ${c.code}`}
        checked={selected}
        onChange={onSelect}
        className={cn(
          "transition-opacity",
          !selecting &&
            "opacity-35 group-hover:opacity-100 focus-within:opacity-100",
        )}
      />
      <button
        type="button"
        onClick={onOpen}
        aria-current={open || undefined}
        className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
      >
        <Poster creative={c} />
        <span className="flex-1 min-w-0">
          <span className="flex items-center justify-between gap-1.5 text-xs">
            <span className="font-medium truncate" style={STRONG}>
              {c.title}
            </span>
            {spendUsd > 0 ? (
              <span
                className="font-medium tabular-nums shrink-0"
                style={{
                  color:
                    roas >= targetRoas
                      ? "var(--b-success-ink)"
                      : "var(--b-pitch-600)",
                }}
              >
                {times(roas, 1)}
              </span>
            ) : (
              c.shots.length > 0 && (
                <span
                  className="text-[11px] tabular-nums shrink-0"
                  title="Shots that are done"
                  style={QUIET}
                >
                  {c.shots.filter((s) => s.done).length}/{c.shots.length}
                </span>
              )
            )}
          </span>
          <span
            className="flex items-center justify-between gap-1.5 text-[11px] mt-0.5 tabular-nums"
            style={QUIET}
          >
            <span className="truncate">
              {c.code} · {counted(ads, "ad")}
            </span>
            {isHiddenGem(c) ? (
              <span
                className="font-medium shrink-0"
                style={{ color: "var(--b-blueprint-400)" }}
              >
                New hook
              </span>
            ) : isWornOut(c) ? (
              <span
                className="font-medium shrink-0"
                style={{ color: "var(--b-orange-900)" }}
              >
                Worn out
              </span>
            ) : hookRate > 0 ? (
              <span className="shrink-0" title="Hook and hold">
                {Math.round(hookRate)}% · {Math.round(holdRate)}%
              </span>
            ) : (
              c.creator !== NOBODY && (
                <span className="truncate max-w-24">{c.creator}</span>
              )
            )}
          </span>
        </span>
      </button>
    </div>
  );
}

function Poster({
  creative: { media, platforms, ratios },
}: {
  creative: AdCreative;
}) {
  const box = "w-9 h-11 rounded-(--b-radius-control) shrink-0 object-cover";
  if (media?.kind === "video")
    return (
      <video
        src={publicUrl(media.url)}
        muted
        playsInline
        preload="metadata"
        className={box}
        style={{ background: "var(--b-cement-200)" }}
      />
    );
  if (media) return <img src={publicUrl(media.url)} alt="" className={box} />;
  return (
    <span
      className={cn(
        box,
        "flex items-center justify-center text-[10px] font-medium tabular-nums",
      )}
      style={{
        ...STRONG,
        background: `linear-gradient(150deg, ${PLATFORM_BY_ID[platforms[0]]?.accent ?? "#2b6bff"}28 0%, var(--b-cement-200) 100%)`,
      }}
    >
      {ratios[0]}
    </span>
  );
}
