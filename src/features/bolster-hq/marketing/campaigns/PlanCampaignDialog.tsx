import { useState } from "react";
import { Choose } from "../../ui";
import { marketingApi } from "../api";
import { Field, FormDialog, Help } from "../parts";
import { AD_PLATFORMS, type AdPlatformId, type MarketingHub } from "../types";

const PLATFORMS = AD_PLATFORMS.map((p) => ({ value: p.id, label: p.label }));

/** Notes a campaign that somebody is going to create. It used to be shown as running. */
export function PlanCampaignDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<AdPlatformId>("meta");
  const [objective, setObjective] = useState("Sales");
  const [budget, setBudget] = useState("50");
  return (
    <FormDialog
      title="Plan a campaign"
      action="Plan it"
      disabled={!name.trim() || !(Number(budget) >= 1)}
      onDo={() =>
        marketingApi.planCampaign(hub.id, {
          name,
          platform,
          objective,
          dailyBudgetUsd: Number(budget),
        })
      }
      onClose={onClose}
    >
      <Help>
        This is a note for now. Create the campaign in the ad network with the
        same name, and the plan becomes the real one when HQ reads it.
      </Help>
      <Field
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Choose
          label="Ad network"
          value={platform}
          onChange={(v) => setPlatform(v ?? "meta")}
          options={PLATFORMS}
        />
        <Field
          label={`${hub.currency} a day`}
          type="number"
          min="1"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
        />
      </div>
      <Field
        label="What it is for"
        value={objective}
        onChange={(e) => setObjective(e.target.value)}
      />
    </FormDialog>
  );
}
