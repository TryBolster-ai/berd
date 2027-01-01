import { useState } from "react";
import { Choose } from "../ui";
import { marketingApi } from "./api";
import { Field, FormDialog, Help } from "./parts";
import { openMarketing } from "./useMarketing";

const VISIBILITY = [
  {
    value: "company" as const,
    label: "Company-wide",
    description: "Everyone in HQ can open it and work on its ads",
    icon: "globe" as const,
  },
  {
    value: "private" as const,
    label: "Private",
    description: "Only you can open it",
    icon: "lock" as const,
  },
];

/** Makes a hub for one brand. It starts empty: it used to come with invented campaigns,
    sales and partners, which looked like the company's own. */
export function AddMarketingDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded?: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [visibility, setVisibility] = useState<"company" | "private">(
    "company",
  );
  return (
    <FormDialog
      title="New marketing hub"
      action="Create"
      disabled={!name.trim()}
      onDo={async () => {
        const hub = await marketingApi.createHub({ name, domain, visibility });
        if (!hub) return null;
        onAdded?.(hub.id);
        openMarketing(hub.id, "overview");
        return hub;
      }}
      onClose={onClose}
    >
      <Help>
        One for each brand or market: its ad accounts, the ads you make for it,
        and the partners who send buyers.
      </Help>
      <Field
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Growth in the US"
      />
      <Field
        label="Website"
        help="Links of ads and partners go there."
        value={domain}
        onChange={(e) => setDomain(e.target.value)}
        placeholder="example.com"
      />
      <Choose
        label="Who can open it"
        options={VISIBILITY}
        value={visibility}
        onChange={(v) => setVisibility(v ?? "company")}
        searchable={false}
      />
    </FormDialog>
  );
}
