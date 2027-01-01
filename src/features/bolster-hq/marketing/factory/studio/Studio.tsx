import { useRef, useState } from "react";
import { Badge, type BadgeTone, Btn, Choose } from "../../../ui";
import { marketingApi } from "../../api";
import { FORMATS, RATIOS, STAGES, stageLabel } from "../../creatives";
import { counted, moneyIn, times } from "../../format";
import {
  copy,
  FormDialog,
  Help,
  Pill,
  QUIET,
  SavedField,
  Segmented,
  STRONG,
} from "../../parts";
import type { AdCreative, CreativeStage, MarketingHub } from "../../types";
import { publicUrl } from "../../useMarketing";
import { PlatformPills } from "../NewAdDialog";
import { Comments } from "./Comments";
import { Footage } from "./Footage";
import { Hooks } from "./Hooks";
import { PlanPanel } from "./PlanPanel";
import { Shots } from "./Shots";

const NEXT: Partial<Record<CreativeStage, [CreativeStage, string]>> = {
  brief: ["produce", "Start production"],
  script: ["produce", "Start production"],
  produce: ["live", "It is live"],
  edit: ["live", "It is live"],
  qa: ["live", "It is live"],
  live: ["winner", "Mark as winner"],
};
const TONES: Partial<Record<CreativeStage, BadgeTone>> = {
  winner: "success",
  live: "info",
  killed: "danger",
};

/** Working on one ad: its footage, what people say about it, its hooks and shots, and the
    campaigns that it goes into. Each field saves itself. There was a Save button, and
    choosing another ad threw away what was not saved. */
export function Studio({
  hub,
  creative,
  onMade,
}: {
  hub: MarketingHub;
  creative: AdCreative;
  /** Another one was made from this. */
  onMade: (id: string) => void;
}) {
  const [tab, setTab] = useState<"hooks" | "shots" | "plan">("hooks");
  const [deleting, setDeleting] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const { id, code, stage, metrics: m } = creative;
  const save = (patch: Partial<AdCreative>) =>
    void marketingApi.updateCreative(hub.id, id, patch);
  const next = NEXT[stage];
  const money = moneyIn(hub.currency);
  const parent = hub.creatives.find((c) => c.id === creative.parentId);

  return (
    <section
      aria-label={`${code} ${creative.title}`}
      className="flex-1 min-w-0 h-full overflow-y-auto b-scroll"
    >
      <div className="p-4 sm:p-5 space-y-4 max-w-4xl">
        <header className="flex flex-wrap items-end justify-between gap-2.5">
          <div className="flex-1 min-w-52 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-medium tabular-nums" style={QUIET}>
                {code}
              </span>
              <Badge tone={TONES[stage] ?? "plain"}>{stageLabel(stage)}</Badge>
              {creative.iterationNote && (
                <span className="text-[11px]" style={QUIET}>
                  {creative.iterationNote}
                </span>
              )}
            </div>
            <SavedField
              aria-label="Title"
              value={creative.title}
              onSave={(title) => title && save({ title })}
              className="font-medium"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Btn
              icon="link"
              title="Shows the brief to somebody outside HQ, who can send footage back there"
              action={() =>
                copy(
                  publicUrl(
                    `/api/v1/marketing/public/creative/${creative.shareToken}`,
                  ),
                  "Copied the address of the brief",
                )
              }
            >
              Share brief
            </Btn>
            <Btn
              title="Another ad that keeps the body of this one"
              action={async () => {
                const made = await marketingApi.iterate(
                  hub.id,
                  id,
                  "hook_swap",
                );
                if (made) onMade(made.creative.id);
              }}
            >
              New version
            </Btn>
            {next && (
              <Btn severity="info" action={() => save({ stage: next[0] })}>
                {next[1]}
              </Btn>
            )}
            <Btn
              square
              icon="trash"
              aria-label={`Delete ${code}`}
              onClick={() => setDeleting(true)}
            />
          </div>
        </header>

        {m.spendUsd > 0 ? (
          <dl className="b-card px-4 py-3 grid grid-cols-3 sm:grid-cols-6 gap-3">
            {[
              { name: "Cost", value: money(m.spendUsd) },
              { name: "Brought in", value: money(m.revenueUsd) },
              { name: "Return", value: times(m.roas) },
              { name: "Hook", value: `${Math.round(m.hookRate)}%` },
              { name: "Hold", value: `${Math.round(m.holdRate)}%` },
              { name: "Seen by each", value: times(m.frequency, 1) },
            ].map(({ name, value }) => (
              <div key={name}>
                <dt className="text-[11px]" style={QUIET}>
                  {name}
                </dt>
                <dd className="text-sm font-medium tabular-nums" style={STRONG}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          stage === "live" && (
            <Help>
              No numbers yet. HQ finds its ads in Meta by {code} in the name of
              the ad.
            </Help>
          )
        )}

        <div className="b-card overflow-hidden">
          <Footage hub={hub} creative={creative} video={video} />
          <Comments hub={hub} creative={creative} video={video} />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Choose
            label="Stage"
            value={stage}
            onChange={(v) => v && save({ stage: v })}
            options={STAGES}
            searchable={false}
          />
          <Choose
            label="Format"
            value={creative.format}
            onChange={(v) => v && save({ format: v })}
            options={
              FORMATS.some((f) => f.value === creative.format)
                ? FORMATS
                : [
                    ...FORMATS,
                    { value: creative.format, label: creative.format },
                  ]
            }
            searchable={false}
          />
          <SavedField
            label="Creator"
            value={creative.creator === "Unassigned" ? "" : creative.creator}
            onSave={(creator) => save({ creator: creator || "Unassigned" })}
            placeholder="Nobody yet"
          />
          <SavedField
            label="Angle"
            value={creative.angle}
            onSave={(angle) => save({ angle })}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset aria-label="Shapes" className="flex flex-wrap gap-1">
            {RATIOS.map((r) => (
              <Pill
                key={r}
                on={creative.ratios.includes(r)}
                accent="#2b6bff"
                onClick={() => {
                  const ratios = creative.ratios.includes(r)
                    ? creative.ratios.filter((x) => x !== r)
                    : [...creative.ratios, r];
                  // An ad has at least one shape.
                  if (ratios.length) save({ ratios });
                }}
              >
                {r}
              </Pill>
            ))}
          </fieldset>
          <PlatformPills
            value={creative.platforms}
            onChange={(platforms) => platforms.length && save({ platforms })}
          />
        </div>

        <div className="space-y-3">
          <Segmented
            label="Parts of the ad"
            className="text-xs"
            value={tab}
            onChange={setTab}
            options={[
              { value: "hooks", label: `Hooks (${creative.hooks.length})` },
              {
                value: "shots",
                label: `Shots (${creative.shots.filter((s) => s.done).length}/${creative.shots.length})`,
              },
              { value: "plan", label: "Campaigns" },
            ]}
          />
          {tab === "hooks" && (
            <Hooks hub={hub} creative={creative} onSave={save} />
          )}
          {tab === "shots" && <Shots creative={creative} onSave={save} />}
          {tab === "plan" && (
            <PlanPanel hub={hub} creative={creative} onSave={save} />
          )}
        </div>
        {parent && (
          <p className="text-[11px]" style={QUIET}>
            Made from {parent.code} · {parent.title}
          </p>
        )}
      </div>

      {deleting && (
        <FormDialog
          title={`Delete ${code}`}
          action="Delete for good"
          danger
          onDo={() => marketingApi.deleteCreative(hub.id, id)}
          onClose={() => setDeleting(false)}
        >
          <Help>
            {creative.assets.length > 0
              ? `Its ${counted(creative.assets.length, "file")} and comments are deleted with it. `
              : ""}
            It cannot be brought back. To keep it and stop working on it, move
            it to Killed.
          </Help>
        </FormDialog>
      )}
    </section>
  );
}
