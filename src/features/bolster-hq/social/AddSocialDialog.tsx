import { useState } from "react";
import { toast } from "sonner";
import { HqDialog } from "../components/HqDialog";
import { Btn, Choose, Input, Switch } from "../ui";
import { socialApi } from "./useSocial";

const VISIBILITY_OPTIONS = [
  {
    value: "company" as const,
    label: "Company workspace",
    description: "Every teammate sees My socials; managers coordinate calendar",
  },
  {
    value: "private" as const,
    label: "Private to me",
    description: "Only visible to you until shared",
  },
];

export function AddSocialDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded?: (id: string) => void;
}) {
  const [name, setName] = useState("Social");
  const [domain, setDomain] = useState("bolsterbuilt.com");
  const [brandHandle, setBrandHandle] = useState("@BolsterBuilt");
  const [visibility, setVisibility] = useState<"company" | "private">(
    "company",
  );
  const [withStarterData, setWithStarterData] = useState(true);

  const create = async () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    try {
      const hub = await socialApi.createHub({
        name: cleanName,
        domain: domain.trim() || "bolsterbuilt.com",
        brandHandle: brandHandle.trim() || "@BolsterBuilt",
        visibility,
        withStarterData,
      });
      onAdded?.(hub.id);
      onClose();
      toast.success(`Created ${hub.name}`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not create Social hub",
      );
    }
  };

  return (
    <HqDialog
      title="New social workspace"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn severity="bolster" disabled={!name.trim()} action={create}>
            Create social
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Social"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Brand handle"
            value={brandHandle}
            onChange={(e) => setBrandHandle(e.target.value)}
            placeholder="@BolsterBuilt"
          />
          <Input
            label="Product domain"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="bolsterbuilt.com"
          />
        </div>
        <Choose
          label="Visibility"
          searchable={false}
          options={VISIBILITY_OPTIONS}
          value={visibility}
          onChange={(v) => v && setVisibility(v)}
        />
        <div
          className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-(--b-radius)"
          style={{ background: "var(--b-cement-100)" }}
        >
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Seed starter formats, watchlist &amp; team queue
          </span>
          <Switch
            checked={withStarterData}
            onChange={setWithStarterData}
            aria-label="Seed starter research and queue"
          />
        </div>
      </div>
    </HqDialog>
  );
}
