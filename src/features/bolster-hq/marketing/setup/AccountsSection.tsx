import { useState } from "react";
import { PageNeeds } from "../../apps/AppNeeds";
import { usePageMissing } from "../../apps/needs";
import { agoOf } from "../../files/panels/when";
import { Badge, Btn, Switch } from "../../ui";
import { marketingApi } from "../api";
import {
  CopyLine,
  FormDialog,
  Help,
  Problem,
  QUIET,
  ROW,
  SavedField,
  Section,
  STRONG,
} from "../parts";
import { AD_PLATFORMS, type AdAccount, type MarketingHub } from "../types";
import { LinkAccountDialog } from "./LinkAccountDialog";

/** What to put in the ads, so that HQ can tell which of them a buyer came from. */
const ADDRESS_PARAMETERS: Record<string, { where: string; text: string }> = {
  "meta-ads": {
    where: "Meta: in each ad under Tracking, URL parameters",
    text: "utm_source=meta&utm_medium=paid&utm_campaign={{campaign.id}}&utm_content={{ad.name}}",
  },
  "google-ads": {
    where: "Google: in the account settings under Final URL suffix",
    text: "utm_source=google&utm_medium=paid&utm_campaign={campaignid}",
  },
};
const NOT_YET = AD_PLATFORMS.filter((p) => !p.appId).map((p) => p.short);

/** The ad accounts that this hub reads and whose campaigns it can change. */
export function AccountsSection({ hub }: { hub: MarketingHub }) {
  const [linking, setLinking] = useState(false);
  const [unlinking, setUnlinking] = useState<AdAccount | null>(null);
  const missing = usePageMissing("marketing");
  // The samples have accounts too, which nobody can do anything with.
  const accounts = hub.sample ? [] : hub.accounts;
  const networks = [...new Set(accounts.map((a) => a.network ?? ""))];

  return (
    <Section
      title="Ad accounts"
      actions={
        hub.can.connect &&
        missing.length === 0 && (
          <Btn icon="plus" onClick={() => setLinking(true)}>
            Link an ad account
          </Btn>
        )
      }
    >
      <Help>
        HQ reads what the ads cost and brought in every hour. It changes a
        campaign only when somebody does that here or approves it.{" "}
        {NOT_YET.slice(0, -1).join(", ")} and {NOT_YET.at(-1)} cannot be linked
        yet. You can still plan ads for them.
      </Help>
      <PageNeeds page="marketing" />

      {accounts.length > 0 && (
        <ul>
          {accounts.map((a) => (
            <li
              key={a.id}
              className="py-3 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-start"
              style={ROW}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium" style={STRONG}>
                    {a.name}
                  </span>
                  <Badge>{a.network === "meta-ads" ? "Meta" : "Google"}</Badge>
                  {a.syncError && <Badge tone="danger">Not reading</Badge>}
                </div>
                <div className="text-[11px] tabular-nums" style={QUIET}>
                  {[
                    a.accountId,
                    a.currency,
                    a.timeZone,
                    a.lastSyncAt && `read ${agoOf(a.lastSyncAt).toLowerCase()}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                {a.syncError && <Problem>{a.syncError}</Problem>}
              </div>
              {hub.can.connect && (
                <Btn
                  size="xs"
                  aria-label={`Unlink ${a.name}`}
                  onClick={() => setUnlinking(a)}
                >
                  Unlink
                </Btn>
              )}
              {a.network === "meta-ads" && hub.can.connect && (
                <MetaPixel hub={hub} account={a} />
              )}
            </li>
          ))}
        </ul>
      )}

      {networks.some((n) => ADDRESS_PARAMETERS[n]) && (
        <div className="space-y-2">
          <h3 className="text-xs font-medium" style={STRONG}>
            Put these in your ads
          </h3>
          <Help>
            Without them HQ cannot tell which campaign somebody came from.
          </Help>
          {networks.map((n) => {
            const { where, text } = ADDRESS_PARAMETERS[n] ?? {};
            return (
              where &&
              text && (
                <div key={n} className="space-y-1">
                  <Help>{where}</Help>
                  <CopyLine text={text} label={where} />
                </div>
              )
            );
          })}
        </div>
      )}

      {linking && (
        <LinkAccountDialog hub={hub} onClose={() => setLinking(false)} />
      )}
      {unlinking && (
        <FormDialog
          title={`Unlink ${unlinking.name}`}
          action="Unlink"
          danger
          onDo={() => marketingApi.unlinkAccount(hub.id, unlinking.id)}
          onClose={() => setUnlinking(null)}
        >
          <Help>
            Its campaigns and numbers leave this hub. Nothing changes in the ad
            network, and you can link it again.
          </Help>
        </FormDialog>
      )}
    </Section>
  );
}

/** Tells Meta of payments that came from its ads. That is information about buyers, so it
    is off until an admin turns it on. */
const MetaPixel = ({
  hub,
  account: a,
}: {
  hub: MarketingHub;
  account: AdAccount;
}) => (
  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
    <SavedField
      label="Meta pixel"
      value={a.pixelId}
      onSave={(pixelId) =>
        void marketingApi.changeAccount(hub.id, a.id, { pixelId })
      }
      placeholder="Its number in Events Manager"
      inputMode="numeric"
    />
    <div className="space-y-1 sm:pt-5">
      <Switch
        checked={Boolean(a.sendPurchases)}
        disabled={!a.pixelId}
        onChange={(sendPurchases) =>
          void marketingApi.changeAccount(hub.id, a.id, { sendPurchases })
        }
        label="Tell Meta about payments"
        description="Meta gets the amount, the click and the buyer's email as a hash, for payments that came from its ads. It then finds more such buyers."
      />
      {a.sendError && <Problem>{a.sendError}</Problem>}
    </div>
  </div>
);
