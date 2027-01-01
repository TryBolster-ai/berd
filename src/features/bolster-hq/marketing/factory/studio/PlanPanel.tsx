import { useState } from "react";
import { toast } from "sonner";
import { Btn } from "../../../ui";
import { marketingApi } from "../../api";
import { adsIn } from "../../creatives";
import { counted, moneyIn } from "../../format";
import { Field, Help, SavedField } from "../../parts";
import type { AdCreative, MarketingHub } from "../../types";
import { useMarketing } from "../../useMarketing";

/** Campaigns for an ad, one on each of its networks. HQ makes the names and links, and
    somebody creates them there. It used to say "Launch" and that they were live, while
    nothing had been sent anywhere. */
export function PlanPanel({
  hub,
  creative,
  onSave,
}: {
  hub: MarketingHub;
  creative: AdCreative;
  onSave: (patch: Partial<AdCreative>) => void;
}) {
  const [budget, setBudget] = useState("50");
  const [audience, setAudience] = useState("");
  const { platforms, ratios, id } = creative;
  const each = adsIn(creative);
  const amount = Number(budget);
  return (
    <div className="b-card p-4 space-y-3">
      <Help>
        HQ gives each version a name and a link. Create the ads in the ad
        network with them, and HQ knows from then on which ad each sale came
        from.
      </Help>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <SavedField
          label="Landing page"
          type="url"
          value={creative.landingUrl}
          onSave={(landingUrl) => onSave({ landingUrl })}
          placeholder="https://example.com"
        />
        <Field
          label="Audience"
          value={audience}
          onChange={(e) => setAudience(e.target.value)}
          placeholder="Builders in Ontario"
        />
        <Field
          label={`${hub.currency} a day on each network`}
          type="number"
          min="1"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Help>
          {counted(each * platforms.length, "ad")} on{" "}
          {counted(platforms.length, "network")},{" "}
          {moneyIn(hub.currency)(amount * platforms.length)} a day together
        </Help>
        <Btn
          severity="bolster"
          disabled={!(amount >= 1)}
          action={async () => {
            const done = await marketingApi.plan(hub.id, id, {
              platforms,
              ratios,
              dailyBudgetUsd: amount,
              audience,
              objective: "Sales",
            });
            if (done)
              toast.success("Planned. The names and links are in Channels.", {
                action: {
                  label: "Show them",
                  onClick: () => useMarketing.getState().setTab("channels"),
                },
              });
          }}
        >
          Plan {platforms.length === 1 ? "the campaign" : "the campaigns"}
        </Btn>
      </div>
    </div>
  );
}
