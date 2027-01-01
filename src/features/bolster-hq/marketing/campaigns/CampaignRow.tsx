import { Fragment, useState } from "react";
import { Badge, type BadgeTone, Btn, Checkbox } from "../../ui";
import { marketingApi } from "../api";
import { counted as howMany, moneyIn, times } from "../format";
import { Roas } from "../overview/NetworkTable";
import {
  Chevron,
  copy,
  PlatformDot,
  Problem,
  QUIET,
  ROW,
  STRONG,
  SUNKEN,
} from "../parts";
import type { AdCampaign, AdSetAd, MarketingHub, Sums } from "../types";
import type { Count } from "../useCounting";

const STATUS: Record<AdCampaign["status"], { label: string; tone: BadgeTone }> =
  {
    active: { label: "On", tone: "success" },
    paused: { label: "Paused", tone: "plain" },
    planned: { label: "Planned", tone: "info" },
    ended: { label: "Ended", tone: "plain" },
  };

const CELL = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";

export function CampaignRow({
  hub,
  campaign,
  sums,
  counted,
  count,
  mayChange,
  selected,
  onSelect,
  onBudget,
  onOpenAd,
}: {
  hub: MarketingHub;
  campaign: AdCampaign;
  sums: Sums | undefined;
  /** Whether HQ could count a sale at all. */
  counted: boolean;
  count: Count;
  mayChange: boolean;
  /** Null when it cannot be chosen. */
  selected: boolean | null;
  onSelect: (on: boolean) => void;
  onBudget: () => void;
  onOpenAd: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const money = moneyIn(hub.currency);
  const { id, name, status, pendingChange } = campaign;
  const isPlan = status === "planned";
  const canRun = mayChange && (status === "active" || status === "paused");
  const canBudget =
    canRun && campaign.dailyBudgetUsd !== null && !campaign.sharedBudget;
  const ads = campaign.adSets.reduce((n, s) => n + s.ads.length, 0);

  return (
    <Fragment>
      <tr
        style={{
          ...ROW,
          background: selected ? "var(--b-selected-bg)" : undefined,
        }}
      >
        <td className="px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            <span className="w-[18px]">
              {selected !== null && (
                <Checkbox
                  aria-label={`Select ${name}`}
                  checked={selected}
                  onChange={onSelect}
                />
              )}
            </span>
            {ads > 0 && (
              <button
                type="button"
                onClick={() => setOpen(!open)}
                aria-expanded={open}
                aria-label={`Ads of ${name}`}
                className="w-5 h-5 inline-flex items-center justify-center rounded b-hover-btn"
                style={QUIET}
              >
                <Chevron open={open} />
              </button>
            )}
          </div>
        </td>
        <td className="px-3 py-2.5 min-w-48">
          <div className="flex items-center gap-2 min-w-0">
            <PlatformDot id={campaign.platform} />
            <div className="min-w-0">
              <div className="font-medium" style={STRONG}>
                {name}
              </div>
              <div className="text-[11px] tabular-nums" style={QUIET}>
                {campaign.objective}
                {ads > 0 && ` · ${howMany(ads, "ad")}`}
              </div>
              {campaign.changeError && (
                <Problem>{campaign.changeError}</Problem>
              )}
            </div>
          </div>
        </td>
        <td className="px-3 py-2.5">
          <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
        </td>
        <td className={CELL} style={STRONG}>
          {canBudget ? (
            <button
              type="button"
              onClick={onBudget}
              aria-label={`Change the budget of ${name}`}
              className="underline decoration-dotted underline-offset-2"
            >
              {money(campaign.dailyBudgetUsd)}
            </button>
          ) : (
            money(campaign.dailyBudgetUsd)
          )}
          {campaign.sharedBudget && (
            <div className="text-[11px]" style={QUIET}>
              Shared
            </div>
          )}
          {pendingChange && (
            <div className="mt-0.5">
              <Badge tone="warn">
                {money(pendingChange.dailyBudgetUsd)} in Needs you
              </Badge>
            </div>
          )}
        </td>
        <td className={CELL} style={STRONG}>
          {isPlan ? "–" : money(sums?.spend ?? 0)}
        </td>
        <td className={CELL} style={QUIET}>
          {times(sums?.networkRoas)}
        </td>
        <td className={CELL}>
          <Roas
            value={counted ? (sums?.roas ?? null) : null}
            target={hub.targetRoas}
          />
        </td>
        <td className={CELL}>{money(sums && count.cpa(sums))}</td>
        <td className="pl-3 pr-4 py-2.5 text-right">
          {canRun && (
            <Btn
              size="xs"
              aria-label={`${status === "active" ? "Pause" : "Turn on"} ${name}`}
              action={() =>
                marketingApi.changeCampaign(hub.id, id, {
                  status: status === "active" ? "paused" : "active",
                })
              }
            >
              {status === "active" ? "Pause" : "Turn on"}
            </Btn>
          )}
          {isPlan && (
            <Btn
              size="xs"
              aria-label={`Delete the plan ${name}`}
              action={() => marketingApi.deletePlan(hub.id, id)}
            >
              Delete
            </Btn>
          )}
        </td>
      </tr>
      {open &&
        campaign.adSets.map((set) => (
          <Fragment key={set.id}>
            <tr style={{ ...SUNKEN, ...ROW }}>
              <td />
              <td className="pl-7 pr-3 py-2 font-medium" style={STRONG}>
                {set.name}
              </td>
              <td colSpan={2} className="px-3 py-2" style={QUIET}>
                {isPlan
                  ? "Create these in the ad network, with these names and links"
                  : "Last 30 days"}
              </td>
              <td className={CELL}>{isPlan ? "" : money(set.spendUsd)}</td>
              <td className={CELL} style={QUIET}>
                {isPlan ? "" : times(returnOf(set))}
              </td>
              <td colSpan={3} />
            </tr>
            {set.ads.map((ad) => (
              <AdRow
                key={ad.id}
                hub={hub}
                ad={ad}
                isPlan={isPlan}
                onOpenAd={onOpenAd}
              />
            ))}
          </Fragment>
        ))}
    </Fragment>
  );
}

const returnOf = ({
  spendUsd = 0,
  valueUsd = 0,
}: {
  spendUsd?: number;
  valueUsd?: number;
}) => (spendUsd > 0 ? valueUsd / spendUsd : null);

function AdRow({
  hub,
  ad,
  isPlan,
  onOpenAd,
}: {
  hub: MarketingHub;
  ad: AdSetAd;
  isPlan: boolean;
  onOpenAd: (id: string) => void;
}) {
  // The code of its cut is in the name of the ad, with or without the dash.
  const plain = ad.name.toUpperCase().replaceAll("-", "");
  const cut = hub.creatives.find((c) =>
    new RegExp(`${c.code.replace("-", "")}(?!\\d)`).test(plain),
  );
  return (
    <tr style={ROW}>
      <td />
      <td colSpan={3} className="pl-12 pr-3 py-1.5">
        <span className="flex flex-wrap items-center gap-2">
          {ad.ratio && <Badge>{ad.ratio}</Badge>}
          <span className="font-medium break-all" style={STRONG}>
            {ad.name}
          </span>
          {cut && (
            <button
              type="button"
              onClick={() => onOpenAd(cut.id)}
              className="hover:underline"
              style={{ color: "var(--b-blueprint-400)" }}
            >
              {cut.code}
            </button>
          )}
        </span>
      </td>
      <td className={CELL}>
        {isPlan ? "" : moneyIn(hub.currency)(ad.spendUsd)}
      </td>
      <td className={CELL} style={QUIET}>
        {isPlan ? "" : times(returnOf(ad))}
      </td>
      <td colSpan={3} className="pl-3 pr-4 py-1.5 text-right">
        {ad.utmUrl && (
          <span className="inline-flex gap-1.5">
            <Btn size="xs" action={() => copy(ad.name, "Copied the name")}>
              Copy name
            </Btn>
            <Btn
              size="xs"
              action={() => copy(ad.utmUrl ?? "", "Copied the link")}
            >
              Copy link
            </Btn>
          </span>
        )}
      </td>
    </tr>
  );
}
