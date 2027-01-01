import { useState } from "react";
import { Choose } from "../../ui";
import { marketingApi } from "../api";
import { FORMATS } from "../creatives";
import { Field, FormDialog, Pill } from "../parts";
import { AD_PLATFORMS, type AdPlatformId, type MarketingHub } from "../types";

/** Begins a cut with what it is about. The rest is filled in where it is worked on. */
export function NewAdDialog({
  hub,
  onAdded,
  onClose,
}: {
  hub: MarketingHub;
  onAdded: (id: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [angle, setAngle] = useState("");
  const [format, setFormat] = useState(FORMATS[0].value);
  const [platforms, setPlatforms] = useState<AdPlatformId[]>(["meta"]);
  return (
    <FormDialog
      title="New ad"
      action="Create"
      disabled={!title.trim() || !platforms.length}
      onDo={async () => {
        const made = await marketingApi.createCreative(hub.id, {
          title: title.trim(),
          angle: angle.trim(),
          format,
          platforms,
        });
        if (made) onAdded(made.creative.id);
        return made;
      }}
      onClose={onClose}
    >
      <Field
        label="Title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Site manager shows the app"
      />
      <Field
        label="Angle"
        help="Why somebody would care. Hooks are written from it."
        value={angle}
        onChange={(e) => setAngle(e.target.value)}
        placeholder="No more paper on Friday afternoon"
      />
      <Choose
        label="Format"
        options={FORMATS}
        value={format}
        onChange={(v) => v && setFormat(v)}
        searchable={false}
      />
      <PlatformPills value={platforms} onChange={setPlatforms} />
    </FormDialog>
  );
}

/** For which networks something is. */
export function PlatformPills({
  value,
  onChange,
}: {
  value: AdPlatformId[];
  onChange: (value: AdPlatformId[]) => void;
}) {
  return (
    <fieldset aria-label="Ad networks" className="flex flex-wrap gap-1">
      {AD_PLATFORMS.map((p) => (
        <Pill
          key={p.id}
          on={value.includes(p.id)}
          accent={p.accent}
          onClick={() =>
            onChange(
              value.includes(p.id)
                ? value.filter((x) => x !== p.id)
                : [...value, p.id],
            )
          }
        >
          {p.short}
        </Pill>
      ))}
    </fieldset>
  );
}
