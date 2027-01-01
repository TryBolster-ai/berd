import { useState } from "react";
import { Choose, Switch } from "../../ui";
import { marketingApi } from "../api";
import { Field, FormDialog, Help } from "../parts";
import type { MarketingHub, Partner, PartnerKind } from "../types";

const KINDS: { value: PartnerKind; label: string; description: string }[] = [
  {
    value: "affiliate",
    label: "Affiliate",
    description: "Recommends you for a share",
  },
  { value: "creator", label: "Creator", description: "Makes ads for you" },
  {
    value: "referral",
    label: "Referral",
    description: "A customer who brings others",
  },
  { value: "agency", label: "Agency", description: "Sells you to its clients" },
];

/** Adds a partner or changes one. The code stays as it is: it is in links that they
    already shared. */
export function PartnerDialog({
  hub,
  partner,
  onClose,
}: {
  hub: MarketingHub;
  partner?: Partner;
  onClose: () => void;
}) {
  const [name, setName] = useState(partner?.name ?? "");
  const [email, setEmail] = useState(partner?.email ?? "");
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<PartnerKind>(partner?.kind ?? "affiliate");
  const [tier, setTier] = useState(partner?.tier ?? "");
  const [share, setShare] = useState(
    String(partner?.commissionPct ?? hub.commissionConfig.affiliatePct),
  );
  const [account, setAccount] = useState(partner?.stripeConnectAccountId ?? "");
  const [active, setActive] = useState(partner?.status !== "paused");
  // Where an approved payout goes cannot change any more.
  const waits = Boolean(partner?.pendingPayout);

  const save = () => {
    const fields = {
      name,
      email,
      kind,
      tier,
      commissionPct: Number(share),
      ...(waits ? {} : { stripeConnectAccountId: account }),
    };
    return partner
      ? marketingApi.updatePartner(hub.id, partner.id, {
          ...fields,
          status: active ? "active" : "paused",
        })
      : marketingApi.addPartner(hub.id, { ...fields, code });
  };

  return (
    <FormDialog
      title={partner ? partner.name : "Add a partner"}
      action={partner ? "Save" : "Add"}
      disabled={!name.trim() || share === ""}
      onDo={save}
      onClose={onClose}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Field
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Choose
          label="Kind"
          options={KINDS}
          value={kind}
          onChange={(v) => setKind(v ?? "affiliate")}
          searchable={false}
        />
        <Field
          label="Group"
          value={tier}
          onChange={(e) => setTier(e.target.value)}
          placeholder="Podcasts"
        />
        <Field
          label="Share of each payment, in percent"
          type="number"
          min="0"
          max="100"
          value={share}
          onChange={(e) => setShare(e.target.value)}
        />
        {!partner && (
          <Field
            label="Code in their link"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Made from the name"
          />
        )}
      </div>
      {partner && share !== String(partner.commissionPct) && (
        <Help>The new share counts for payments from now on.</Help>
      )}
      <Field
        label="Their Stripe account"
        help={
          waits
            ? "It cannot change while a payout to them is on its way."
            : "Only needed when HQ pays them. It starts with acct_."
        }
        disabled={waits}
        value={account}
        onChange={(e) => setAccount(e.target.value)}
        placeholder="acct_"
      />
      {partner && (
        <Switch
          checked={active}
          onChange={setActive}
          label="Earns from new payments"
          description="Off keeps what they earned so far, and their link goes on working."
        />
      )}
    </FormDialog>
  );
}
