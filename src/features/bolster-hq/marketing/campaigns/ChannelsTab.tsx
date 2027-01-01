import { useState } from "react";
import { Btn, Checkbox } from "../../ui";
import { marketingApi } from "../api";
import { CountNote } from "../CountNote";
import { moneyIn } from "../format";
import {
  FormDialog,
  HEAD_ROW,
  Help,
  Pill,
  PlatformDot,
  QUIET,
  SelectionBar,
  TH,
} from "../parts";
import {
  type AdCampaign,
  type AdPlatformId,
  type MarketingHub,
  PLATFORM_BY_ID,
} from "../types";
import { useCounting } from "../useCounting";
import { BudgetDialog } from "./BudgetDialog";
import { CampaignRow } from "./CampaignRow";
import { PlanCampaignDialog } from "./PlanCampaignDialog";

/** Changes that the ad network takes. Of a plan there is nothing to pause, and what ended
    there cannot be started again from here. */
export const isReal = ({ status }: AdCampaign) =>
  status === "active" || status === "paused";

/** All campaigns: those of the linked accounts, which change in the ad network, and plans,
    which somebody still has to create there. */
export function ChannelsTab({
  hub,
  onOpenAd,
  onSetup,
}: {
  hub: MarketingHub;
  onOpenAd: (id: string) => void;
  onSetup: () => void;
}) {
  const { numbers, count } = useCounting(hub);
  const [platform, setPlatform] = useState<AdPlatformId | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [planning, setPlanning] = useState(false);
  const [raising, setRaising] = useState(false);
  const [budgetOf, setBudgetOf] = useState<string | null>(null);

  // One that ended long ago has nothing to say about these days.
  const shown = hub.campaigns.filter(
    (c) => c.status !== "ended" || (numbers?.campaigns[c.id]?.spend ?? 0) > 0,
  );
  const platforms = [...new Set(shown.map((c) => c.platform))];
  const rows = shown.filter((c) => !platform || c.platform === platform);
  const mayChange = hub.can.manage && !hub.sample;
  const choosable = mayChange ? rows.filter(isReal) : [];
  const chosen = choosable.filter((c) => selected.includes(c.id));
  const edited = hub.campaigns.find((c) => c.id === budgetOf);

  const forAll = async (op: "pause" | "enable" | "raise_15") => {
    const done = await marketingApi.bulkCampaigns(
      hub.id,
      chosen.map((c) => c.id),
      op,
    );
    if (done) setSelected([]);
    return done;
  };

  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-4 pb-20">
      <div className="flex flex-wrap items-center gap-1.5">
        <Pill on={!platform} onClick={() => setPlatform(null)}>
          All ({shown.length})
        </Pill>
        {platforms.map((id) => (
          <Pill
            key={id}
            on={platform === id}
            accent={PLATFORM_BY_ID[id].accent}
            onClick={() => setPlatform(platform === id ? null : id)}
          >
            {platform !== id && <PlatformDot id={id} />}
            {PLATFORM_BY_ID[id].short}
          </Pill>
        ))}
        <div className="ml-auto flex items-center gap-1.5">
          {hub.can.connect && (
            <Btn icon="plug" onClick={onSetup}>
              Ad accounts
            </Btn>
          )}
          <Btn icon="plus" onClick={() => setPlanning(true)}>
            Plan a campaign
          </Btn>
        </div>
      </div>

      <CountNote hub={hub} onSetup={onSetup} />

      {rows.length === 0 ? (
        <p className="b-card p-8 text-center text-sm" style={QUIET}>
          No campaigns here. They come from the ad accounts that are linked in
          Setup, and from ads that you plan in the Factory.
        </p>
      ) : (
        <div className="b-card overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr style={HEAD_ROW}>
                <th className="w-16 px-3 py-2.5 text-left">
                  {choosable.length > 0 && (
                    <Checkbox
                      aria-label="Select all"
                      checked={chosen.length === choosable.length}
                      onChange={(on) =>
                        setSelected(on ? choosable.map((c) => c.id) : [])
                      }
                    />
                  )}
                </th>
                <th className={`${TH} text-left`}>Campaign</th>
                <th className={`${TH} text-left`}>Status</th>
                <th className={`${TH} text-right`}>A day</th>
                <th className={`${TH} text-right`}>Spend</th>
                <th className={`${TH} text-right`}>Network says</th>
                <th className={`${TH} text-right`}>HQ counts</th>
                <th className={`${TH} text-right`}>Cost of a sale</th>
                <th className={`${TH} text-right pr-4`}>
                  <span className="sr-only">What you can do</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((campaign) => (
                <CampaignRow
                  key={campaign.id}
                  hub={hub}
                  campaign={campaign}
                  sums={numbers?.campaigns[campaign.id]}
                  counted={Boolean(numbers?.countedFrom)}
                  count={count}
                  mayChange={mayChange}
                  selected={
                    choosable.includes(campaign)
                      ? selected.includes(campaign.id)
                      : null
                  }
                  onSelect={(on) =>
                    setSelected((ids) =>
                      on
                        ? [...ids, campaign.id]
                        : ids.filter((id) => id !== campaign.id),
                    )
                  }
                  onBudget={() => setBudgetOf(campaign.id)}
                  onOpenAd={onOpenAd}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SelectionBar count={chosen.length} onClear={() => setSelected([])}>
        <Btn action={() => forAll("pause")}>Pause</Btn>
        <Btn action={() => forAll("enable")}>Turn on</Btn>
        <Btn severity="bolster" onClick={() => setRaising(true)}>
          Raise 15%
        </Btn>
      </SelectionBar>

      {raising && (
        <RaiseDialog
          hub={hub}
          campaigns={chosen}
          onDo={() => forAll("raise_15")}
          onClose={() => setRaising(false)}
        />
      )}
      {planning && (
        <PlanCampaignDialog hub={hub} onClose={() => setPlanning(false)} />
      )}
      {edited && (
        <BudgetDialog
          hub={hub}
          campaign={edited}
          onClose={() => setBudgetOf(null)}
        />
      )}
    </div>
  );
}

/** Asks first, with what it comes to: this spends more money from today on. */
function RaiseDialog({
  hub,
  campaigns,
  onDo,
  onClose,
}: {
  hub: MarketingHub;
  campaigns: AdCampaign[];
  onDo: () => Promise<unknown>;
  onClose: () => void;
}) {
  const money = moneyIn(hub.currency);
  const sum = campaigns.reduce((n, c) => n + (c.dailyBudgetUsd ?? 0), 0);
  return (
    <FormDialog
      title="Raise the daily budget by 15%"
      action="Raise"
      onDo={onDo}
      onClose={onClose}
    >
      <Help>
        {campaigns.map((c) => c.name).join(", ")}: from {money(sum)} to{" "}
        {money(sum * 1.15)} a day together. It changes in the ad network right
        away.
      </Help>
    </FormDialog>
  );
}
