import { useState } from "react";
import { toast } from "sonner";
import { HqDialog } from "../components/HqDialog";
import { Btn, Choose, Input, Switch } from "../ui";
import { marketingApi, openMarketing } from "./useMarketing";

const VISIBILITY_OPTIONS = [
  {
    value: "company" as const,
    label: "Company-wide",
    description: "Everyone in HQ can open this Marketing & Ad Factory",
    icon: "globe" as const,
  },
  {
    value: "private" as const,
    label: "Private (only me)",
    description: "Only visible to you until you invite teammates",
    icon: "lock" as const,
  },
];

/** Dialog opened from `Stuff -> + -> Marketing` to spin up a new Ad, Content & Video Factory hub. */
export function AddMarketingDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded?: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("bolsterbuilt.com");
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState("25000");
  const [targetRoas, setTargetRoas] = useState("3.2");
  const [targetCacUsd, setTargetCacUsd] = useState("140");
  const [visibility, setVisibility] = useState<"company" | "private">(
    "company",
  );
  const [withStarterData, setWithStarterData] = useState(true);

  const handleCreate = async () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const created = await marketingApi.createHub({
      name: cleanName,
      domain: domain.trim() || "bolsterbuilt.com",
      monthlyBudgetUsd: Number(monthlyBudgetUsd) || 25000,
      targetRoas: Number(targetRoas) || 3.2,
      targetCacUsd: Number(targetCacUsd) || 140,
      visibility,
      withStarterData,
    });
    onAdded?.(created.id);
    onClose();
    openMarketing(created.id, "overview");
    toast.success(`Created Marketing hub “${created.name}”`);
  };

  return (
    <HqDialog
      title="New marketing & ad factory"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn severity="bolster" disabled={!name.trim()} action={handleCreate}>
            Create marketing hub
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          One workspace for Meta, Google, Bing, X, TikTok &amp; YouTube ads,
          your video/UGC creative factory, competitor swipe files, automated
          rules, and referrals &amp; affiliates.
        </p>

        <div className="space-y-1">
          <label
            htmlFor="mkt-hub-name"
            className="block text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Hub name
          </label>
          <Input
            id="mkt-hub-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Q2 Growth & Ad Factory, US Paid Acquisition"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="mkt-hub-domain"
            className="block text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Primary brand domain (for UTMs &amp; referral links)
          </label>
          <Input
            id="mkt-hub-domain"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="bolsterbuilt.com"
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="space-y-1">
            <label
              htmlFor="mkt-hub-budget"
              className="block text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Monthly budget ($)
            </label>
            <Input
              id="mkt-hub-budget"
              type="number"
              value={monthlyBudgetUsd}
              onChange={(e) => setMonthlyBudgetUsd(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="mkt-hub-roas"
              className="block text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Target ROAS (x)
            </label>
            <Input
              id="mkt-hub-roas"
              type="number"
              step="0.1"
              value={targetRoas}
              onChange={(e) => setTargetRoas(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="mkt-hub-cac"
              className="block text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Target CAC ($)
            </label>
            <Input
              id="mkt-hub-cac"
              type="number"
              value={targetCacUsd}
              onChange={(e) => setTargetCacUsd(e.target.value)}
            />
          </div>
        </div>

        <Choose
          label="Visibility"
          options={VISIBILITY_OPTIONS}
          value={visibility}
          onChange={(v) => setVisibility(v ?? "company")}
          searchable={false}
        />

        <div
          className="p-3 rounded-(--b-radius-control) flex items-center justify-between gap-3"
          style={{ background: "var(--b-cement-100)" }}
        >
          <div className="min-w-0">
            <div
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Pre-load starter playbooks &amp; templates
            </div>
            <div className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              Includes sample Hook/Hold briefs, automation rules, and affiliate
              tiers so you can customize immediately.
            </div>
          </div>
          <Switch
            checked={withStarterData}
            onChange={setWithStarterData}
            aria-label="Pre-load starter playbooks"
          />
        </div>
      </div>
    </HqDialog>
  );
}
