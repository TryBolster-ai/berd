import { useState } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { Btn, Choose, Switch } from "../../ui";
import { type HubSettings, marketingApi } from "../api";
import { FormDialog, Help, SavedField, Section } from "../parts";
import type { MarketingHub } from "../types";

const nameOf = new Intl.DisplayNames("en", { type: "currency" });
const CURRENCIES = Intl.supportedValuesOf("currency").map((code) => ({
  value: code,
  label: `${code} · ${nameOf.of(code)}`,
}));

/** What the hub is called, what it aims for, who sees it, and deleting it. For its owner
    and admins. */
export function HubSection({ hub }: { hub: MarketingHub }) {
  const [deleting, setDeleting] = useState(false);
  const me = useBolsterHqStore((s) => s.currentUserId);
  if (!hub.can.manage) return null;
  const save = (patch: HubSettings) =>
    void marketingApi.updateHub(hub.id, patch);

  return (
    <Section
      title="This hub"
      actions={
        <Btn icon="trash" onClick={() => setDeleting(true)}>
          Delete
        </Btn>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <SavedField
          label="Name"
          value={hub.name}
          onSave={(name) => save({ name })}
        />
        <SavedField
          label="Website"
          value={hub.domain}
          onSave={(domain) => save({ domain })}
          placeholder="example.com"
        />
        <SavedField
          label="Monthly budget"
          help="Only to compare with. HQ does not stop ads that go over it."
          type="number"
          min="0"
          value={String(hub.monthlyBudgetUsd)}
          onSave={(v) => save({ monthlyBudgetUsd: Number(v) })}
        />
        <SavedField
          label="Target return, times the spend"
          help="What falls below it is marked."
          type="number"
          min="0"
          step="0.1"
          value={String(hub.targetRoas)}
          onSave={(v) => save({ targetRoas: Number(v) })}
        />
      </div>
      <div className="max-w-sm">
        <Choose
          label="Currency"
          value={hub.currency}
          disabled={hub.accounts.length > 0}
          onChange={(currency) =>
            currency &&
            void marketingApi.updateHub(hub.id, {
              commissionConfig: { currency },
            })
          }
          options={CURRENCIES}
        />
        {hub.accounts.length > 0 && (
          <Help>It is the one of its ad accounts.</Help>
        )}
      </div>
      <div className="flex flex-wrap gap-x-10 gap-y-3">
        {/* An admin who made somebody else's hub private would lock themselves out. */}
        {hub.ownerId === me && (
          <Switch
            checked={hub.visibility === "private"}
            onChange={(on) => save({ visibility: on ? "private" : "company" })}
            label="Private"
            description="Only you can open it."
          />
        )}
        <Switch
          checked={hub.status === "paused"}
          onChange={(on) => save({ status: on ? "paused" : "active" })}
          label="Paused"
          description="HQ stops reading its accounts and running its rules. The ads go on."
        />
      </div>

      {deleting && (
        <FormDialog
          title={`Delete ${hub.name}`}
          action="Delete for good"
          danger
          onDo={() => marketingApi.deleteHub(hub.id)}
          onClose={() => setDeleting(false)}
        >
          <Help>
            Its ads with their footage, ideas, plans, partners and numbers are
            deleted and cannot be brought back. Nothing changes in the ad
            networks or in Stripe.
          </Help>
        </FormDialog>
      )}
    </Section>
  );
}
