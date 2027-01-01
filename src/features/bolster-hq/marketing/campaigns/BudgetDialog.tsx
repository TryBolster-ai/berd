import { useState } from "react";
import { marketingApi } from "../api";
import { Field, FormDialog, Help } from "../parts";
import type { AdCampaign, MarketingHub } from "../types";

/** What a campaign may spend a day. It changes in the ad network, so it is never saved
    while somebody is still typing. */
export function BudgetDialog({
  hub,
  campaign,
  onClose,
}: {
  hub: MarketingHub;
  campaign: AdCampaign;
  onClose: () => void;
}) {
  const [budget, setBudget] = useState(String(campaign.dailyBudgetUsd ?? ""));
  const amount = Number(budget);
  return (
    <FormDialog
      title={`Budget of ${campaign.name}`}
      action="Change it"
      disabled={!(amount >= 1) || amount === campaign.dailyBudgetUsd}
      onDo={() =>
        marketingApi.changeCampaign(hub.id, campaign.id, {
          dailyBudgetUsd: amount,
        })
      }
      onClose={onClose}
    >
      <Field
        label={`${hub.currency} a day`}
        type="number"
        min="1"
        step="0.01"
        value={budget}
        onChange={(e) => setBudget(e.target.value)}
      />
      <Help>It changes in the ad network right away.</Help>
    </FormDialog>
  );
}
