import { Fragment, useMemo, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { copyToClipboard } from "../platform/bridge";
import { Badge, Btn, Checkbox, Choose, Input, Switch } from "../ui";
import {
  AD_PLATFORMS,
  type AdAccount,
  type AdPlatformId,
  type AffiliatePartner,
  type AiMediaProviderId,
  type AttributionModelId,
  type MarketingHub,
  type OptimizerCadence,
  PLATFORM_BY_ID,
  type TimeframeId,
} from "./types";
import {
  marketingApi,
  resolveMarketingPublicUrl,
  useMarketing,
} from "./useMarketing";

const fmtUsd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

const TF_SCALE: Record<TimeframeId, number> = {
  "7d": 0.26,
  "14d": 0.49,
  "30d": 1,
  "90d": 2.74,
};

const MODEL_FACTOR: Record<AttributionModelId, number> = {
  first_party: 1,
  platform: 1.13,
  first_click: 0.94,
  linear: 1.03,
};

const CADENCE_OPTIONS: ReadonlyArray<{
  id: OptimizerCadence;
  label: string;
}> = [
  { id: "manual", label: "Manual" },
  { id: "15m", label: "15m" },
  { id: "hourly", label: "Hourly" },
  { id: "6h", label: "6h" },
];

/**
 * Channels Tab:
 * Connected network pills with EMQ health + expandable Campaign -> Ad Set -> Ad hierarchy
 * + Release 1010 18px bulk-select table with floating bottom capsule bar.
 */
export function ChannelsTab({
  hub,
  timeframe,
  attributionModel,
  onSelectCreative,
}: {
  hub: MarketingHub;
  timeframe: TimeframeId;
  attributionModel: AttributionModelId;
  onSelectCreative?: (creativeId: string) => void;
}) {
  const [platformFilter, setPlatformFilter] = useState<AdPlatformId | "all">(
    "all",
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [connectingPlatform, setConnectingPlatform] =
    useState<AdPlatformId | null>(null);
  const [creatingCampaign, setCreatingCampaign] = useState(false);

  const scale = TF_SCALE[timeframe];
  const attrFactor = MODEL_FACTOR[attributionModel];

  const rows = useMemo(
    () =>
      hub.campaigns.filter(
        (c) => platformFilter === "all" || c.platform === platformFilter,
      ),
    [hub.campaigns, platformFilter],
  );

  const toggleSelect = (id: string, checked: boolean) =>
    setSelectedIds((prev) =>
      checked
        ? Array.from(new Set([...prev, id]))
        : prev.filter((x) => x !== id),
    );

  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));

  const allSelected =
    rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));

  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-4 relative pb-20">
      {/* Connected Ad Network Strip with EMQ Health */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPlatformFilter("all")}
          className="px-3 py-1.5 rounded-full text-xs font-medium transition"
          style={
            platformFilter === "all"
              ? { background: "var(--b-pitch)", color: "var(--b-white)" }
              : {
                  background: "var(--b-white)",
                  color: "var(--b-pitch-600)",
                  border: "1px solid var(--b-line-card)",
                }
          }
        >
          All ({hub.campaigns.length})
        </button>

        {AD_PLATFORMS.map((p) => {
          const acc = hub.accounts.find((a) => a.platform === p.id);
          const isConnected = acc?.status === "connected";
          const active = platformFilter === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                isConnected
                  ? setPlatformFilter(active ? "all" : p.id)
                  : setConnectingPlatform(p.id)
              }
              className="px-3 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition"
              style={
                active
                  ? { background: p.accent, color: "#ffffff" }
                  : {
                      background: "var(--b-white)",
                      color: isConnected
                        ? "var(--b-pitch)"
                        : "var(--b-pitch-500)",
                      border: "1px solid var(--b-line-card)",
                    }
              }
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  background: isConnected
                    ? active
                      ? "#ffffff"
                      : p.accent
                    : "var(--b-pitch-300)",
                }}
              />
              <span>{p.short}</span>
              {isConnected ? (
                <span className="text-[10px] opacity-70 tabular-nums">
                  {(acc?.emqScore ?? 8.8).toFixed(1)}
                </span>
              ) : (
                <span className="text-[10px] opacity-75">+</span>
              )}
            </button>
          );
        })}

        <div className="ml-auto flex items-center gap-1.5">
          <Btn
            size="sm"
            severity="bolster"
            icon="plus"
            onClick={() => setCreatingCampaign(true)}
          >
            New campaign
          </Btn>
        </div>
      </div>

      {/* Expandable Campaign -> Ad Set -> Ad Table */}
      <div className="b-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr
                style={{
                  background: "var(--b-cement-100)",
                  color: "var(--b-pitch-600)",
                  borderBottom: "1px solid var(--b-line-card)",
                }}
              >
                <th className="w-16 px-3 py-2.5 text-left">
                  <Checkbox
                    checked={allSelected}
                    onChange={(c) =>
                      setSelectedIds(c ? rows.map((r) => r.id) : [])
                    }
                  />
                </th>
                <th className="text-left font-medium px-3 py-2.5">
                  Campaign / Ad set / Ad
                </th>
                <th className="text-left font-medium px-3 py-2.5">Status</th>
                <th className="text-right font-medium px-3 py-2.5">Daily</th>
                <th className="text-right font-medium px-3 py-2.5">Spend</th>
                <th className="text-right font-medium px-3 py-2.5">Platform</th>
                <th className="text-right font-medium px-3 py-2.5">
                  Attributed
                </th>
                <th className="text-right font-medium px-4 py-2.5">CPA</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((cmp) => {
                const meta = PLATFORM_BY_ID[cmp.platform];
                const checked = selectedIds.includes(cmp.id);
                const expanded = Boolean(expandedIds[cmp.id]);
                const adSets = cmp.adSets ?? [];
                const spend = Math.round(cmp.spendUsd * scale);
                const rev = Math.round(cmp.revenueUsd * scale * attrFactor);
                const trueRoas =
                  spend > 0 ? rev / spend : cmp.attributedRoas * attrFactor;
                const belowTarget = trueRoas > 0 && trueRoas < hub.targetRoas;

                return (
                  <Fragment key={cmp.id}>
                    <tr
                      style={{
                        borderBottom: "1px solid var(--b-line-card)",
                        background: checked
                          ? "var(--b-selected-bg)"
                          : undefined,
                      }}
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <Checkbox
                            checked={checked}
                            onChange={(v) => toggleSelect(cmp.id, v)}
                          />
                          <button
                            type="button"
                            onClick={() => toggleExpand(cmp.id)}
                            aria-label={
                              expanded
                                ? `Collapse ${cmp.name}`
                                : `Expand ${cmp.name}`
                            }
                            className="w-5 h-5 inline-flex items-center justify-center rounded b-hover-btn"
                            style={{ color: "var(--b-pitch-500)" }}
                          >
                            <FaIcon
                              name="chevronRight"
                              className={cn(
                                "w-2.5 h-2.5 transition-transform duration-200 motion-reduce:transition-none",
                                expanded && "rotate-90",
                              )}
                            />
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => toggleExpand(cmp.id)}
                          className="text-left flex items-center gap-2 min-w-0"
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ background: meta?.accent ?? "#2b6bff" }}
                          />
                          <div className="min-w-0">
                            <div
                              className="font-medium truncate"
                              style={{ color: "var(--b-pitch)" }}
                            >
                              {cmp.name}
                            </div>
                            <div
                              className="text-[11px] tabular-nums"
                              style={{ color: "var(--b-pitch-500)" }}
                            >
                              {cmp.objective} · {adSets.length} ad sets
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            void marketingApi.updateCampaign(hub.id, cmp.id, {
                              status:
                                cmp.status === "active" ? "paused" : "active",
                            })
                          }
                        >
                          <Badge
                            tone={cmp.status === "active" ? "success" : "plain"}
                          >
                            {cmp.status === "active" ? "Active" : "Paused"}
                          </Badge>
                        </button>
                      </td>
                      <td
                        className="px-3 py-2.5 text-right tabular-nums"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {fmtUsd(cmp.dailyBudgetUsd)}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right tabular-nums"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {fmtUsd(spend)}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right tabular-nums"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {cmp.platformRoas
                          ? `${cmp.platformRoas.toFixed(2)}x`
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {belowTarget ? (
                          <Badge tone="warn">{trueRoas.toFixed(2)}x</Badge>
                        ) : (
                          <span
                            className="font-medium"
                            style={{ color: "var(--b-pitch)" }}
                          >
                            {trueRoas ? `${trueRoas.toFixed(2)}x` : "—"}
                          </span>
                        )}
                      </td>
                      <td
                        className="px-4 py-2.5 text-right tabular-nums"
                        style={{ color: "var(--b-pitch-600)" }}
                      >
                        {cmp.cpaUsd ? fmtUsd(cmp.cpaUsd) : "—"}
                      </td>
                    </tr>

                    {/* Expanded Ad Sets & Ads */}
                    {expanded &&
                      adSets.map((adSet) => (
                        <Fragment key={adSet.id}>
                          <tr
                            style={{
                              background: "var(--b-cement-100)",
                              borderBottom: "1px solid var(--b-line-card)",
                            }}
                          >
                            <td />
                            <td className="pl-7 pr-3 py-2">
                              <div
                                className="font-medium"
                                style={{ color: "var(--b-pitch)" }}
                              >
                                {adSet.name}
                              </div>
                              <div
                                className="text-[11px]"
                                style={{ color: "var(--b-pitch-500)" }}
                              >
                                {adSet.audience} · {adSet.bidStrategy}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <Badge tone="plain">Ad set</Badge>
                            </td>
                            <td
                              className="px-3 py-2 text-right tabular-nums"
                              style={{ color: "var(--b-pitch-600)" }}
                            >
                              {fmtUsd(adSet.dailyBudgetUsd)}
                            </td>
                            <td
                              className="px-3 py-2 text-right tabular-nums"
                              style={{ color: "var(--b-pitch-600)" }}
                            >
                              {fmtUsd(adSet.spendUsd * scale)}
                            </td>
                            <td className="px-3 py-2 text-right">—</td>
                            <td
                              className="px-3 py-2 text-right tabular-nums font-medium"
                              style={{ color: "var(--b-pitch)" }}
                            >
                              {adSet.attributedRoas
                                ? `${(adSet.attributedRoas * attrFactor).toFixed(2)}x`
                                : "—"}
                            </td>
                            <td className="px-4 py-2 text-right">—</td>
                          </tr>

                          {adSet.ads.map((ad) => (
                            <tr
                              key={ad.id}
                              style={{
                                background: "var(--b-cement-50)",
                                borderBottom: "1px solid var(--b-line-card)",
                              }}
                            >
                              <td />
                              <td className="pl-12 pr-3 py-1.5" colSpan={2}>
                                <button
                                  type="button"
                                  disabled={!ad.creativeId}
                                  onClick={() =>
                                    ad.creativeId &&
                                    onSelectCreative?.(ad.creativeId)
                                  }
                                  className="inline-flex items-center gap-2 text-left hover:underline disabled:no-underline"
                                  style={{ color: "var(--b-pitch)" }}
                                >
                                  <Badge tone="plain">{ad.ratio}</Badge>
                                  <span className="font-medium">{ad.name}</span>
                                </button>
                              </td>
                              <td
                                colSpan={3}
                                className="px-3 py-1.5 text-right text-[11px] tabular-nums"
                                style={{ color: "var(--b-pitch-500)" }}
                              >
                                {ad.hookRate
                                  ? `Hook ${ad.hookRate}% · Hold ${ad.holdRate ?? 0}%`
                                  : "Active ad"}
                              </td>
                              <td
                                className="px-3 py-1.5 text-right tabular-nums font-medium"
                                style={{ color: "var(--b-pitch)" }}
                              >
                                {ad.roas ? `${ad.roas.toFixed(2)}x` : "—"}
                              </td>
                              <td />
                            </tr>
                          ))}
                        </Fragment>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Release 1010 Floating Bottom Capsule Bulk Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30">
          <div
            className="rounded-full px-3.5 py-2 flex items-center gap-2 text-xs shadow-lg"
            style={{
              background: "var(--b-fixed-black)",
              color: "#ffffff",
              border: "1px solid rgba(255,255,255,0.14)",
            }}
          >
            <span className="font-medium tabular-nums px-1">
              {selectedIds.length} selected
            </span>
            <Btn
              size="sm"
              severity="secondary"
              action={async () => {
                await marketingApi.bulkCampaigns(hub.id, selectedIds, "pause");
                setSelectedIds([]);
              }}
            >
              Pause
            </Btn>
            <Btn
              size="sm"
              severity="secondary"
              action={async () => {
                await marketingApi.bulkCampaigns(hub.id, selectedIds, "enable");
                setSelectedIds([]);
              }}
            >
              Enable
            </Btn>
            <Btn
              size="sm"
              severity="bolster"
              action={async () => {
                await marketingApi.bulkCampaigns(
                  hub.id,
                  selectedIds,
                  "scale_15",
                );
                setSelectedIds([]);
              }}
            >
              Scale +15%
            </Btn>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2 py-1 opacity-75 hover:opacity-100"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {connectingPlatform && (
        <ConnectAccountDialog
          hub={hub}
          platform={connectingPlatform}
          existing={hub.accounts.find((a) => a.platform === connectingPlatform)}
          onClose={() => setConnectingPlatform(null)}
        />
      )}
      {creatingCampaign && (
        <NewCampaignDialog
          hub={hub}
          onClose={() => setCreatingCampaign(false)}
        />
      )}
    </div>
  );
}

/**
 * Partners Tab:
 * Referrals, Affiliates & UGC Creators with zero-login external Partner Portal links,
 * 1-click Needs you payout approvals, and compact UTM/ref builder.
 */
export function PartnersTab({ hub }: { hub: MarketingHub }) {
  const [addingPartner, setAddingPartner] = useState(false);
  const [stripePartner, setStripePartner] = useState<AffiliatePartner | null>(
    null,
  );
  const [utmSource, setUtmSource] = useState("meta");
  const [utmCampaign, setUtmCampaign] = useState("q2-ugc");
  const [refCode, setRefCode] = useState(hub.partners[0]?.code ?? "partner");

  const totals = useMemo(() => {
    const rev = hub.partners.reduce((s, p) => s + p.revenueUsd, 0);
    const unpaid = hub.partners.reduce((s, p) => s + p.unpaidCommissionUsd, 0);
    const paid = hub.partners.reduce((s, p) => s + p.paidCommissionUsd, 0);
    const conv = hub.partners.reduce((s, p) => s + p.conversions, 0);
    return { rev, unpaid, paid, conv };
  }, [hub.partners]);

  const generatedLink = `https://${hub.domain}/?ref=${encodeURIComponent(refCode)}&utm_source=${encodeURIComponent(utmSource)}&utm_medium=partner&utm_campaign=${encodeURIComponent(utmCampaign)}`;

  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-4">
      {/* 4 Clean KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="b-card p-3.5">
          <div className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            Revenue
          </div>
          <div
            className="text-xl font-medium tabular-nums mt-1"
            style={{ color: "var(--b-pitch)" }}
          >
            {fmtUsd(totals.rev)}
          </div>
        </div>
        <div className="b-card p-3.5">
          <div className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            Conversions
          </div>
          <div
            className="text-xl font-medium tabular-nums mt-1"
            style={{ color: "var(--b-pitch)" }}
          >
            {totals.conv}
          </div>
        </div>
        <div className="b-card p-3.5">
          <div className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            Unpaid
          </div>
          <div
            className="text-xl font-medium tabular-nums mt-1"
            style={{ color: "var(--b-pitch)" }}
          >
            {fmtUsd(totals.unpaid)}
          </div>
        </div>
        <div className="b-card p-3.5">
          <div className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            Paid
          </div>
          <div
            className="text-xl font-medium tabular-nums mt-1"
            style={{ color: "var(--b-pitch)" }}
          >
            {fmtUsd(totals.paid)}
          </div>
        </div>
      </div>

      {/* Partners Table */}
      <section className="b-card overflow-hidden">
        <div
          className="px-4 h-12 flex items-center justify-between gap-2"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div className="flex items-center gap-2">
            <h2
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Partners
            </h2>
            <Badge tone="plain">
              {hub.commissionConfig.affiliatePct}% ·{" "}
              {hub.commissionConfig.cookieWindowDays}d
            </Badge>
          </div>
          <Btn
            size="sm"
            severity="bolster"
            icon="plus"
            onClick={() => setAddingPartner(true)}
          >
            Add partner
          </Btn>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr
                style={{
                  background: "var(--b-cement-100)",
                  color: "var(--b-pitch-600)",
                  borderBottom: "1px solid var(--b-line-card)",
                }}
              >
                <th className="text-left font-medium px-4 py-2">Partner</th>
                <th className="text-left font-medium px-3 py-2">Link</th>
                <th className="text-right font-medium px-3 py-2">
                  Clicks / Conv.
                </th>
                <th className="text-right font-medium px-3 py-2">Revenue</th>
                <th className="text-right font-medium px-3 py-2">Unpaid</th>
                <th className="text-right font-medium px-4 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {hub.partners.map((p) => {
                const refUrl = `https://${hub.domain}/?ref=${p.code}`;
                const portalUrl = p.portalToken
                  ? resolveMarketingPublicUrl(
                      `/api/v1/marketing/public/partner/${encodeURIComponent(p.portalToken)}`,
                    )
                  : "";
                return (
                  <tr
                    key={p.id}
                    style={{ borderBottom: "1px solid var(--b-line-card)" }}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {p.name}
                        </span>
                        <Badge tone={p.kind === "creator" ? "info" : "plain"}>
                          {p.kind}
                        </Badge>
                      </div>
                      <div
                        className="flex flex-wrap items-center gap-1.5 text-[11px] mt-0.5"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        <span>{p.tier}</span>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={() => setStripePartner(p)}
                          className="inline-flex items-center gap-1 hover:underline"
                          style={{
                            color: p.stripeConnectAccountId
                              ? "var(--b-blueprint-400)"
                              : "var(--b-pitch-500)",
                            fontFamily: p.stripeConnectAccountId
                              ? "var(--b-font-mono)"
                              : undefined,
                          }}
                        >
                          <FaIcon name="brandStripe" className="w-2.5 h-2.5" />
                          <span>
                            {p.stripeConnectAccountId || "Set Stripe acct"}
                          </span>
                        </button>
                        {p.payouts && p.payouts.length > 0 && (
                          <Badge tone="success">
                            Paid {fmtUsd(p.payouts[0].amountUsd)} ·{" "}
                            {p.payouts[0].id.slice(0, 10)}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          void copyToClipboard(refUrl);
                          toast.success(`Copied ?ref=${p.code}`);
                        }}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-(--b-radius-control) whitespace-nowrap"
                        style={{
                          background: "var(--b-cement-100)",
                          color: "var(--b-pitch)",
                          fontFamily: "var(--b-font-mono)",
                        }}
                      >
                        <span>?ref={p.code}</span>
                        <FaIcon name="copy" className="w-2.5 h-2.5" />
                      </button>
                    </td>
                    <td
                      className="px-2.5 py-2.5 text-right tabular-nums whitespace-nowrap"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {p.clicks.toLocaleString()} / {p.conversions}
                    </td>
                    <td
                      className="px-2.5 py-2.5 text-right tabular-nums font-medium whitespace-nowrap"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {fmtUsd(p.revenueUsd)}
                    </td>
                    <td
                      className="px-2.5 py-2.5 text-right tabular-nums font-medium whitespace-nowrap"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {fmtUsd(p.unpaidCommissionUsd)}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {portalUrl && (
                          <Btn
                            size="sm"
                            severity="secondary"
                            onClick={() => {
                              void copyToClipboard(portalUrl);
                              toast.success("Copied external Partner Portal");
                            }}
                          >
                            Portal
                          </Btn>
                        )}
                        {p.status === "payout_queued" ? (
                          <Badge tone="warn">In Needs you</Badge>
                        ) : p.unpaidCommissionUsd > 0 ? (
                          <Btn
                            size="sm"
                            severity="secondary"
                            action={() =>
                              marketingApi.queuePartnerPayout(hub.id, p.id)
                            }
                          >
                            Queue payout
                          </Btn>
                        ) : (
                          <Badge tone="success">Settled</Badge>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Compact Link Builder */}
      <section className="b-card p-3.5 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Input
            value={refCode}
            onChange={(e) => setRefCode(e.target.value)}
            placeholder="ref code"
          />
          <Input
            value={utmSource}
            onChange={(e) => setUtmSource(e.target.value)}
            placeholder="utm_source"
          />
          <Input
            value={utmCampaign}
            onChange={(e) => setUtmCampaign(e.target.value)}
            placeholder="utm_campaign"
          />
        </div>
        <div
          className="px-3 py-2 rounded-(--b-radius-control) flex items-center justify-between gap-2 text-xs"
          style={{ background: "var(--b-cement-100)" }}
        >
          <code
            className="truncate"
            style={{
              color: "var(--b-pitch)",
              fontFamily: "var(--b-font-mono)",
            }}
          >
            {generatedLink}
          </code>
          <Btn
            size="sm"
            severity="secondary"
            onClick={() => {
              void copyToClipboard(generatedLink);
              toast.success("Copied link");
            }}
          >
            Copy
          </Btn>
        </div>
      </section>

      {addingPartner && (
        <AddPartnerDialog hub={hub} onClose={() => setAddingPartner(false)} />
      )}
      {stripePartner && (
        <PartnerStripeDialog
          hub={hub}
          partner={stripePartner}
          onClose={() => setStripePartner(null)}
        />
      )}
    </div>
  );
}

/**
 * Setup Tab:
 * Background rule scheduler + live First-Party Pixel & CAPI stream + Vault connectors + Guardrails.
 */
export function SetupTab({ hub }: { hub: MarketingHub }) {
  const [connectingPlatform, setConnectingPlatform] =
    useState<AdPlatformId | null>(null);
  const [addingRule, setAddingRule] = useState(false);
  const [editingStripe, setEditingStripe] = useState(false);
  const [editingStorage, setEditingStorage] = useState(false);
  const [editingAi, setEditingAi] = useState(false);
  const [budgetCap, setBudgetCap] = useState(String(hub.monthlyBudgetUsd));
  const [targetRoas, setTargetRoas] = useState(String(hub.targetRoas));
  const [autoLimit, setAutoLimit] = useState(String(hub.autoScaleLimitUsd));

  const eventState = useMarketing((s) => s.eventsByHub[hub.id]);
  const liveEvents = eventState?.events ?? [];
  const cadence: OptimizerCadence =
    hub.commissionConfig.optimizerCadence ?? "manual";

  const pixelSrc = resolveMarketingPublicUrl(
    `/api/v1/marketing/pixel.js?hub=${encodeURIComponent(hub.id)}`,
  );
  const pixelSnippet = `<script async src="${pixelSrc}"></script>`;
  const stripeWebhookUrl = resolveMarketingPublicUrl(
    "/api/v1/marketing/webhooks/stripe",
  );
  const storageCfg = hub.commissionConfig.storageConfig;
  const aiProviders = hub.commissionConfig.aiProviders ?? {};

  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-5 max-w-4xl">
      {/* 1. Rules & Background Scheduler */}
      <section className="b-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Automation rules
            </h2>
            <div
              className="inline-flex items-center p-0.5 rounded-full text-[11px]"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-line-card)",
              }}
            >
              {CADENCE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    void marketingApi.setSchedulerCadence(hub.id, opt.id)
                  }
                  className="px-2 py-0.5 rounded-full font-medium transition"
                  style={
                    cadence === opt.id
                      ? {
                          background: "var(--b-white)",
                          color: "var(--b-pitch)",
                        }
                      : { color: "var(--b-pitch-500)" }
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Btn
              size="sm"
              severity="secondary"
              icon="plus"
              onClick={() => setAddingRule(true)}
            >
              Rule
            </Btn>
            <Btn
              size="sm"
              severity="bolster"
              action={() => marketingApi.evaluateRules(hub.id)}
            >
              Run now
            </Btn>
          </div>
        </div>

        <div className="space-y-1.5">
          {hub.rules.map((rule) => (
            <div
              key={rule.id}
              className="rounded-(--b-radius) px-3 py-2 flex items-center justify-between gap-3"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-line-card)",
              }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="text-xs font-medium"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {rule.name}
                  </span>
                  <Badge tone={rule.requireApproval ? "warn" : "success"}>
                    {rule.requireApproval ? "Needs you" : "Auto"}
                  </Badge>
                </div>
                <div
                  className="text-[11px]"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {rule.condition}
                </div>
              </div>
              <Switch
                checked={rule.enabled}
                onChange={(v) =>
                  void marketingApi.toggleRule(hub.id, rule.id, v)
                }
              />
            </div>
          ))}
        </div>

        {hub.ruleRuns.length > 0 && (
          <div className="space-y-1">
            {hub.ruleRuns[0].actions.slice(0, 6).map((act) => (
              <div
                key={`${act.ruleId}-${act.target}-${act.action}`}
                className="px-3 py-1.5 rounded-(--b-radius-control) flex items-center justify-between gap-2 text-xs"
                style={{ background: "var(--b-cement-100)" }}
              >
                <span className="truncate" style={{ color: "var(--b-pitch)" }}>
                  <span className="font-medium">{act.target}:</span>{" "}
                  {act.action}
                </span>
                <Badge tone={act.needsApproval ? "warn" : "success"}>
                  {act.needsApproval ? "Needs you" : "Applied"}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Live First-Party Pixel & CAPI Collector */}
      <section className="b-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              First-party pixel &amp; CAPI
            </h2>
            <Badge tone="success">
              EMQ {(eventState?.avgEmq ?? 8.9).toFixed(1)}
            </Badge>
          </div>
          <div className="flex items-center gap-1.5">
            <Btn
              size="sm"
              severity="secondary"
              onClick={() => {
                void copyToClipboard(pixelSnippet);
                toast.success("Copied pixel tag");
              }}
            >
              Copy tag
            </Btn>
            <Btn
              size="sm"
              severity="info"
              action={() =>
                marketingApi.fireTestConversion(hub.id, {
                  platform: "meta",
                  revenueUsd: 495,
                  includePartner: true,
                })
              }
            >
              Fire test conversion
            </Btn>
          </div>
        </div>

        <code
          className="block p-2.5 rounded-(--b-radius-control) text-[11px] overflow-x-auto"
          style={{
            background: "var(--b-cement-100)",
            color: "var(--b-pitch)",
            fontFamily: "var(--b-font-mono)",
          }}
        >
          {pixelSnippet}
        </code>

        {liveEvents.length > 0 && (
          <div className="space-y-1 max-h-40 overflow-y-auto b-scroll">
            {liveEvents.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                className="px-2.5 py-1.5 rounded-(--b-radius-control) flex items-center justify-between gap-2 text-xs tabular-nums"
                style={{ background: "var(--b-cement-100)" }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Badge
                    tone={
                      ev.eventType === "capi_forward"
                        ? "info"
                        : ev.revenueUsd > 0
                          ? "success"
                          : "plain"
                    }
                  >
                    {ev.eventType}
                  </Badge>
                  <span
                    className="truncate"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {ev.utmSource || ev.clickSource || "direct"}
                    {ev.refCode ? ` · ?ref=${ev.refCode}` : ""}
                    {ev.utmContent ? ` · ${ev.utmContent}` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {ev.revenueUsd > 0 && (
                    <span
                      className="font-medium"
                      style={{ color: "var(--b-success-ink)" }}
                    >
                      {fmtUsd(ev.revenueUsd)}
                    </span>
                  )}
                  <span
                    className="text-[11px]"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    EMQ {ev.emqScore.toFixed(1)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2b. Stripe Webhook Attribution & Connect Auto-Payouts */}
      <section className="b-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FaIcon name="brandStripe" className="w-4 h-4" />
            <h2
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Stripe webhook &amp; Connect payouts
            </h2>
            <Badge
              tone={hub.commissionConfig.stripeConnected ? "success" : "plain"}
            >
              {hub.commissionConfig.stripeConnected ? "Live Vault" : "Sandbox"}
            </Badge>
          </div>
          <div className="flex items-center gap-1.5">
            <Btn
              size="sm"
              severity="secondary"
              onClick={() => setEditingStripe(true)}
            >
              Vault keys
            </Btn>
            <Btn
              size="sm"
              severity="info"
              action={() => marketingApi.fireTestStripeInvoice(hub.id, 790)}
            >
              Test invoice.paid
            </Btn>
          </div>
        </div>

        <div
          className="px-2.5 py-2 rounded-(--b-radius-control) flex items-center justify-between gap-2 text-[11px]"
          style={{ background: "var(--b-cement-100)" }}
        >
          <code
            className="truncate"
            style={{
              color: "var(--b-pitch)",
              fontFamily: "var(--b-font-mono)",
            }}
          >
            POST {stripeWebhookUrl}
          </code>
          <Btn
            size="sm"
            severity="secondary"
            onClick={() => {
              void copyToClipboard(stripeWebhookUrl);
              toast.success("Copied Stripe webhook URL");
            }}
          >
            Copy URL
          </Btn>
        </div>
      </section>

      {/* 2c. S3 / Cloudflare R2 Storage & AI Creative Providers */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="b-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2
                className="text-sm font-medium truncate"
                style={{ color: "var(--b-pitch)" }}
              >
                Media storage
              </h2>
              <Badge tone={storageCfg?.bucket ? "success" : "plain"}>
                {storageCfg?.bucket ? "S3 / R2" : "Local disk"}
              </Badge>
            </div>
            <Btn
              size="sm"
              severity="secondary"
              onClick={() => setEditingStorage(true)}
            >
              Configure
            </Btn>
          </div>
          <div
            className="text-xs truncate"
            style={{
              color: "var(--b-pitch-500)",
              fontFamily: storageCfg?.bucket ? "var(--b-font-mono)" : undefined,
            }}
          >
            {storageCfg?.bucket
              ? `${storageCfg.bucket} · ${storageCfg.region || "auto"}`
              : "SigV4 S3 / Cloudflare R2 bucket"}
          </div>
        </section>

        <section className="b-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              AI creative studio
            </h2>
            <Btn
              size="sm"
              severity="secondary"
              onClick={() => setEditingAi(true)}
            >
              API keys
            </Btn>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["nano_banana", "Nano Banana"],
                ["veo", "Veo"],
                ["heygen", "HeyGen"],
              ] as const
            ).map(([id, label]) => (
              <Badge key={id} tone={aiProviders[id] ? "success" : "plain"}>
                {label} · {aiProviders[id] ? "Live" : "Preview"}
              </Badge>
            ))}
          </div>
        </section>
      </div>

      {/* 3. Vault Ad Network Connectors */}
      <section className="b-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Ad accounts
          </h2>
          <Btn
            size="sm"
            severity="secondary"
            action={() => marketingApi.syncAccounts(hub.id)}
          >
            Sync all
          </Btn>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {AD_PLATFORMS.map((p) => {
            const acc = hub.accounts.find((a) => a.platform === p.id);
            const isConnected = acc?.status === "connected";
            return (
              <div
                key={p.id}
                className="rounded-(--b-radius) p-2.5 flex items-center justify-between gap-2"
                style={{
                  background: "var(--b-cement-100)",
                  border: "1px solid var(--b-line-card)",
                }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: p.accent }}
                    />
                    <span
                      className="text-xs font-medium truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {p.label}
                    </span>
                    {isConnected && (
                      <Badge tone="success">
                        EMQ {(acc?.emqScore ?? 8.8).toFixed(1)}
                      </Badge>
                    )}
                  </div>
                  <div
                    className="text-[11px] truncate mt-0.5 tabular-nums"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    {isConnected
                      ? `${acc?.accountId} · ${fmtUsd(acc?.monthlySpend || 0)}`
                      : p.authKind}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {isConnected && (
                    <Btn
                      size="sm"
                      severity="secondary"
                      action={() => marketingApi.syncAccounts(hub.id, acc.id)}
                    >
                      Sync
                    </Btn>
                  )}
                  <Btn
                    size="sm"
                    severity={isConnected ? "secondary" : "bolster"}
                    onClick={() => setConnectingPlatform(p.id)}
                  >
                    {isConnected ? "Edit" : "Connect"}
                  </Btn>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Budget Guardrails */}
      <section className="b-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Guardrails
          </h2>
          <Btn
            size="sm"
            severity="bolster"
            action={async () => {
              await marketingApi.updateHub(hub.id, {
                monthlyBudgetUsd: Number(budgetCap) || 25000,
                targetRoas: Number(targetRoas) || 3.2,
                autoScaleLimitUsd: Number(autoLimit) || 500,
              });
              toast.success("Saved guardrails");
            }}
          >
            Save
          </Btn>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="space-y-1">
            <span style={{ color: "var(--b-pitch-500)" }}>Monthly cap ($)</span>
            <Input
              type="number"
              value={budgetCap}
              onChange={(e) => setBudgetCap(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <span style={{ color: "var(--b-pitch-500)" }}>Target ROAS (x)</span>
            <Input
              type="number"
              step="0.1"
              value={targetRoas}
              onChange={(e) => setTargetRoas(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <span style={{ color: "var(--b-pitch-500)" }}>
              Auto-launch cap ($/day)
            </span>
            <Input
              type="number"
              value={autoLimit}
              onChange={(e) => setAutoLimit(e.target.value)}
            />
          </div>
        </div>
      </section>

      {connectingPlatform && (
        <ConnectAccountDialog
          hub={hub}
          platform={connectingPlatform}
          existing={hub.accounts.find((a) => a.platform === connectingPlatform)}
          onClose={() => setConnectingPlatform(null)}
        />
      )}
      {addingRule && (
        <AddRuleDialog hub={hub} onClose={() => setAddingRule(false)} />
      )}
      {editingStripe && (
        <StripeVaultDialog hub={hub} onClose={() => setEditingStripe(false)} />
      )}
      {editingStorage && (
        <StorageVaultDialog
          hub={hub}
          onClose={() => setEditingStorage(false)}
        />
      )}
      {editingAi && (
        <AiProviderVaultDialog hub={hub} onClose={() => setEditingAi(false)} />
      )}
    </div>
  );
}

function ConnectAccountDialog({
  hub,
  platform,
  existing,
  onClose,
}: {
  hub: MarketingHub;
  platform: AdPlatformId;
  existing?: AdAccount;
  onClose: () => void;
}) {
  const meta = PLATFORM_BY_ID[platform];
  const [accountId, setAccountId] = useState(existing?.accountId ?? "");
  const [pixelId, setPixelId] = useState(existing?.pixelId ?? "");
  const [accessToken, setAccessToken] = useState("");
  const [capiEnabled, setCapiEnabled] = useState(existing?.capiEnabled ?? true);
  const [oauthMissing, setOauthMissing] = useState<string[]>([]);

  return (
    <HqDialog
      title={`Connect ${meta.label}`}
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!accountId.trim()}
            action={async () => {
              await marketingApi.connectAccount(hub.id, {
                platform,
                accountId: accountId.trim(),
                pixelId: pixelId.trim(),
                accessToken: accessToken.trim() || undefined,
                capiEnabled,
              });
              onClose();
            }}
          >
            Save to Vault
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Btn
            severity="info"
            className="w-full justify-center"
            action={async () => {
              const res = await marketingApi.startOAuth(hub.id, platform);
              if (res?.missingEnvVars?.length) {
                setOauthMissing(res.missingEnvVars);
              }
            }}
          >
            <FaIcon name="external" className="w-3 h-3" />
            Connect with OAuth 2.0
          </Btn>
          {oauthMissing.length > 0 && (
            <div
              className="text-[11px] px-2.5 py-1.5 rounded-(--b-radius-control)"
              style={{
                background: "var(--b-cement-100)",
                color: "var(--b-pitch-600)",
                fontFamily: "var(--b-font-mono)",
              }}
            >
              Set env: {oauthMissing.join(", ")}
            </div>
          )}
        </div>

        <div
          className="text-[11px] text-center"
          style={{ color: "var(--b-pitch-500)" }}
        >
          or save token directly to Vault
        </div>

        <Input
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          placeholder="Ad account ID"
        />
        <Input
          value={pixelId}
          onChange={(e) => setPixelId(e.target.value)}
          placeholder="Pixel / Conversion ID"
        />
        <Input
          type="password"
          value={accessToken}
          onChange={(e) => setAccessToken(e.target.value)}
          placeholder="OAuth / API token (encrypted in Vault)"
        />
        <div className="flex items-center justify-between pt-1 text-xs">
          <span style={{ color: "var(--b-pitch)" }}>
            Server-side CAPI / Enhanced Conversions
          </span>
          <Switch checked={capiEnabled} onChange={setCapiEnabled} />
        </div>
      </div>
    </HqDialog>
  );
}

function NewCampaignDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<AdPlatformId>("meta");
  const [objective, setObjective] = useState("Conversions");
  const [dailyBudgetUsd, setDailyBudgetUsd] = useState("150");

  return (
    <HqDialog
      title="New campaign"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!name.trim()}
            action={async () => {
              await marketingApi.createCampaign(hub.id, {
                name: name.trim(),
                platform,
                objective,
                dailyBudgetUsd: Number(dailyBudgetUsd) || 150,
              });
              toast.success("Created campaign");
              onClose();
            }}
          >
            Create
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Campaign name"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <Choose
            value={platform}
            onChange={(v) => setPlatform(v as AdPlatformId)}
            options={AD_PLATFORMS.map((p) => ({
              value: p.id,
              label: p.label,
            }))}
          />
          <Input
            type="number"
            value={dailyBudgetUsd}
            onChange={(e) => setDailyBudgetUsd(e.target.value)}
            placeholder="Daily budget ($)"
          />
        </div>
        <Input
          value={objective}
          onChange={(e) => setObjective(e.target.value)}
          placeholder="Objective"
        />
      </div>
    </HqDialog>
  );
}

function AddPartnerDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [kind, setKind] = useState<
    "affiliate" | "creator" | "referral" | "agency"
  >("affiliate");
  const [code, setCode] = useState("");
  const [commissionPct, setCommissionPct] = useState("20");

  return (
    <HqDialog
      title="Add partner"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!name.trim()}
            action={async () => {
              await marketingApi.addPartner(hub.id, {
                name: name.trim(),
                email: email.trim(),
                kind,
                code:
                  code.trim() ||
                  name
                    .trim()
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, ""),
                commissionPct: Number(commissionPct) || 20,
              });
              toast.success("Added partner");
              onClose();
            }}
          >
            Add
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Partner or creator name"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <Choose
            value={kind}
            onChange={(v) =>
              setKind(v as "affiliate" | "creator" | "referral" | "agency")
            }
            options={[
              { value: "affiliate", label: "Affiliate" },
              { value: "creator", label: "UGC creator" },
              { value: "referral", label: "Customer referral" },
              { value: "agency", label: "Agency" },
            ]}
          />
          <Input
            type="number"
            value={commissionPct}
            onChange={(e) => setCommissionPct(e.target.value)}
            placeholder="Commission (%)"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="?ref= code"
          />
          <Input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
          />
        </div>
      </div>
    </HqDialog>
  );
}

function AddRuleDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [metric, setMetric] = useState<
    "roas_below" | "roas_above" | "frequency_above" | "hidden_gem"
  >("roas_above");
  const [threshold, setThreshold] = useState("3.8");
  const [minSpendUsd, setMinSpendUsd] = useState("500");
  const [requireApproval, setRequireApproval] = useState(true);

  return (
    <HqDialog
      title="New rule"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!name.trim()}
            action={async () => {
              await marketingApi.addRule(hub.id, {
                name: name.trim(),
                metric,
                threshold: Number(threshold) || 3.5,
                minSpendUsd: Number(minSpendUsd) || 300,
                condition: `${metric} threshold ${threshold} (min $${minSpendUsd})`,
                requireApproval,
              });
              toast.success("Added rule");
              onClose();
            }}
          >
            Add rule
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Rule name"
        />
        <Choose
          value={metric}
          onChange={(v) =>
            setMetric(
              v as
                | "roas_below"
                | "roas_above"
                | "frequency_above"
                | "hidden_gem",
            )
          }
          options={[
            { value: "roas_above", label: "Scale winner (ROAS >= threshold)" },
            { value: "roas_below", label: "Kill bleeder (ROAS < threshold)" },
            { value: "frequency_above", label: "Fatigue refresh (Freq >=)" },
            { value: "hidden_gem", label: "Hidden gem hook swap" },
          ]}
        />
        <div className="grid grid-cols-2 gap-2.5">
          <Input
            type="number"
            step="0.1"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            placeholder="Threshold"
          />
          <Input
            type="number"
            value={minSpendUsd}
            onChange={(e) => setMinSpendUsd(e.target.value)}
            placeholder="Min spend ($)"
          />
        </div>
        <div className="flex items-center justify-between text-xs">
          <span style={{ color: "var(--b-pitch)" }}>
            Require Needs you approval
          </span>
          <Switch checked={requireApproval} onChange={setRequireApproval} />
        </div>
      </div>
    </HqDialog>
  );
}

function PartnerStripeDialog({
  hub,
  partner,
  onClose,
}: {
  hub: MarketingHub;
  partner: AffiliatePartner;
  onClose: () => void;
}) {
  const [acctId, setAcctId] = useState(partner.stripeConnectAccountId ?? "");

  return (
    <HqDialog
      title={`Stripe Connect · ${partner.name}`}
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!acctId.trim()}
            action={async () => {
              await marketingApi.updatePartner(hub.id, partner.id, {
                stripeConnectAccountId: acctId.trim(),
              });
              onClose();
            }}
          >
            Save account
          </Btn>
        </>
      }
    >
      <div className="space-y-2.5 text-xs">
        <Input
          value={acctId}
          onChange={(e) => setAcctId(e.target.value)}
          placeholder="acct_1Q..."
        />
        <div style={{ color: "var(--b-pitch-500)" }}>
          Approving a queued payout in Needs you automatically executes a Stripe
          Connect transfer to this account.
        </div>
      </div>
    </HqDialog>
  );
}

function StripeVaultDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [secretKey, setSecretKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");

  return (
    <HqDialog
      title="Stripe Vault credentials"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!secretKey.trim() && !webhookSecret.trim()}
            action={async () => {
              await marketingApi.saveIntegrationCredentials(hub.id, {
                kind: "stripe",
                secretKey: secretKey.trim() || undefined,
                webhookSecret: webhookSecret.trim() || undefined,
              });
              onClose();
            }}
          >
            Save to Vault
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          type="password"
          value={secretKey}
          onChange={(e) => setSecretKey(e.target.value)}
          placeholder="Stripe secret key (sk_live_...)"
        />
        <Input
          type="password"
          value={webhookSecret}
          onChange={(e) => setWebhookSecret(e.target.value)}
          placeholder="Webhook signing secret (whsec_...)"
        />
      </div>
    </HqDialog>
  );
}

function StorageVaultDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const cur = hub.commissionConfig.storageConfig;
  const [bucket, setBucket] = useState(cur?.bucket ?? "");
  const [endpoint, setEndpoint] = useState(cur?.endpoint ?? "");
  const [region, setRegion] = useState(cur?.region ?? "auto");
  const [cdnPublicUrl, setCdnPublicUrl] = useState(cur?.cdnPublicUrl ?? "");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");

  return (
    <HqDialog
      title="S3 / Cloudflare R2 media storage"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!bucket.trim()}
            action={async () => {
              await marketingApi.saveIntegrationCredentials(hub.id, {
                kind: "s3",
                bucket: bucket.trim(),
                endpoint: endpoint.trim(),
                region: region.trim() || "auto",
                cdnPublicUrl: cdnPublicUrl.trim(),
                accessKeyId: accessKeyId.trim() || undefined,
                secretAccessKey: secretAccessKey.trim() || undefined,
              });
              onClose();
            }}
          >
            Save storage
          </Btn>
        </>
      }
    >
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <Input
            value={bucket}
            onChange={(e) => setBucket(e.target.value)}
            placeholder="Bucket name"
          />
          <Input
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="Region (auto / us-east-1)"
          />
        </div>
        <Input
          value={endpoint}
          onChange={(e) => setEndpoint(e.target.value)}
          placeholder="Endpoint (https://<acct>.r2.cloudflarestorage.com)"
        />
        <Input
          value={cdnPublicUrl}
          onChange={(e) => setCdnPublicUrl(e.target.value)}
          placeholder="Public CDN URL (optional)"
        />
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="password"
            value={accessKeyId}
            onChange={(e) => setAccessKeyId(e.target.value)}
            placeholder="Access key ID"
          />
          <Input
            type="password"
            value={secretAccessKey}
            onChange={(e) => setSecretAccessKey(e.target.value)}
            placeholder="Secret access key"
          />
        </div>
      </div>
    </HqDialog>
  );
}

function AiProviderVaultDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [provider, setProvider] = useState<AiMediaProviderId>("nano_banana");
  const [apiKey, setApiKey] = useState("");

  return (
    <HqDialog
      title="AI creative studio API key"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!apiKey.trim()}
            action={async () => {
              await marketingApi.saveIntegrationCredentials(hub.id, {
                kind: "ai",
                provider,
                apiKey: apiKey.trim(),
              });
              onClose();
            }}
          >
            Save to Vault
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <Choose
          value={provider}
          onChange={(v) => setProvider(v as AiMediaProviderId)}
          options={[
            { value: "nano_banana", label: "Nano Banana (Gemini Image)" },
            { value: "veo", label: "Veo (AI Video)" },
            { value: "heygen", label: "HeyGen (AI UGC Avatar)" },
          ]}
        />
        <Input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="Provider API key (encrypted in Vault)"
        />
      </div>
    </HqDialog>
  );
}
