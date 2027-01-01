import { useState } from "react";
import { agoOf } from "../../files/panels/when";
import { Btn, Choose, Switch } from "../../ui";
import { marketingApi } from "../api";
import { moneyIn } from "../format";
import {
  Chevron,
  Field,
  FormDialog,
  Help,
  Pill,
  QUIET,
  ROW,
  Section,
  STRONG,
} from "../parts";
import {
  type AdPlatformId,
  type MarketingHub,
  type OptimizerCadence,
  PLATFORM_BY_ID,
  type RuleMetric,
} from "../types";

const CADENCES: { value: OptimizerCadence; label: string }[] = [
  { value: "manual", label: "Only when somebody runs them" },
  { value: "15m", label: "Every 15 minutes" },
  { value: "hourly", label: "Every hour" },
  { value: "6h", label: "Every 6 hours" },
];

/** What each kind of rule looks at and then does. In one place, so that the list and the
    form say the same. */
const METRICS: Record<
  RuleMetric,
  {
    label: string;
    unit: string;
    when: (n: number) => string;
    does: string;
    start: number;
  }
> = {
  roas_below: {
    label: "A cut loses money",
    unit: "Brings in less than, times its cost",
    when: (n) => `a cut brings in less than ${n}x`,
    does: "moves it to Killed. Its ads go on until you pause them.",
    start: 1.5,
  },
  roas_above: {
    label: "A campaign does well",
    unit: "Brings in at least, times its cost",
    when: (n) => `a campaign brings in ${n}x or more`,
    does: "asks an admin in Needs you to give it 20% more a day.",
    start: 3.5,
  },
  frequency_above: {
    label: "People saw a cut too often",
    unit: "Times each person saw it",
    when: (n) => `people saw a cut ${n} times each`,
    does: "starts a new one with another hook.",
    start: 3.2,
  },
  hidden_gem: {
    label: "Few stop for a cut, but they stay",
    unit: "Percent of them who see half",
    when: (n) => `under 25% stop for a cut and ${n}% of them stay`,
    does: "starts a new one with another hook.",
    start: 42,
  },
};
/** The networks whose numbers HQ reads. A rule about another one would never do anything. */
const READ: AdPlatformId[] = ["meta", "google", "youtube"];

export function RulesSection({ hub }: { hub: MarketingHub }) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const money = moneyIn(hub.currency);
  const last = hub.ruleRuns[0];
  const { manage } = hub.can;

  return (
    <Section
      title="Rules"
      actions={
        manage && (
          <>
            <Btn icon="plus" onClick={() => setAdding(true)}>
              Add a rule
            </Btn>
            {!hub.sample && (
              <Btn action={() => marketingApi.runRules(hub.id)}>Run now</Btn>
            )}
          </>
        )
      }
    >
      <Help>
        Rules look at the last 30 days. None of them changes a campaign by
        itself: more money a day is always asked in Needs you first. A campaign
        is judged by the sales that HQ counted, a cut by what Meta says.
      </Help>
      {manage && !hub.sample && (
        <div className="max-w-sm">
          <Choose
            label="Run them"
            value={hub.commissionConfig.optimizerCadence}
            onChange={(v) =>
              v &&
              void marketingApi.updateHub(hub.id, {
                commissionConfig: { optimizerCadence: v },
              })
            }
            options={CADENCES}
            searchable={false}
          />
        </div>
      )}
      <ul>
        {hub.rules.map((r) => (
          <li
            key={r.id}
            className="py-2.5 flex items-start justify-between gap-3"
            style={ROW}
          >
            <Switch
              checked={r.enabled}
              disabled={!manage}
              onChange={(enabled) =>
                void marketingApi.updateRule(hub.id, r.id, { enabled })
              }
              label={r.name}
              description={`When ${METRICS[r.metric].when(r.threshold)} after ${money(r.minSpendUsd)}, HQ ${METRICS[r.metric].does} ${r.platforms.map((p) => PLATFORM_BY_ID[p].short).join(", ")}.`}
            />
            {manage && (
              <Btn
                size="xs"
                square
                icon="trash"
                aria-label={`Delete the rule ${r.name}`}
                action={() => marketingApi.deleteRule(hub.id, r.id)}
              />
            )}
          </li>
        ))}
      </ul>
      {last && (
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            disabled={!last.actions.length}
            className="inline-flex items-center gap-1.5 text-xs font-medium"
            style={STRONG}
          >
            {last.actions.length > 0 && <Chevron open={open} />}
            Last run {agoOf(last.at).toLowerCase()}:{" "}
            {last.triggered ? `${last.triggered} done` : "nothing to do"}
          </button>
          {open && (
            <ul>
              {last.actions.map((a) => (
                <li
                  key={`${a.ruleId}-${a.target}`}
                  className="py-1.5 text-xs"
                  style={ROW}
                >
                  <span style={STRONG}>{a.target}</span>
                  <span style={QUIET}>{` · ${a.action}`}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {adding && <RuleDialog hub={hub} onClose={() => setAdding(false)} />}
    </Section>
  );
}

function RuleDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [metric, setMetric] = useState<RuleMetric>("roas_below");
  const [threshold, setThreshold] = useState(String(METRICS.roas_below.start));
  const [spend, setSpend] = useState("300");
  const [platforms, setPlatforms] = useState<AdPlatformId[]>(["meta"]);
  const isCampaign = metric === "roas_above";
  return (
    <FormDialog
      title="Add a rule"
      action="Add"
      disabled={!name.trim() || !threshold || (isCampaign && !platforms.length)}
      onDo={() =>
        marketingApi.addRule(hub.id, {
          name,
          metric,
          threshold: Number(threshold),
          minSpendUsd: Number(spend),
          // Cuts are known by the names of ads, which only Meta tells HQ about.
          platforms: isCampaign ? platforms : ["meta"],
        })
      }
      onClose={onClose}
    >
      <Field
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Choose
        label="When"
        value={metric}
        onChange={(v) => {
          if (!v) return;
          setMetric(v);
          setThreshold(String(METRICS[v].start));
        }}
        options={(Object.keys(METRICS) as RuleMetric[]).map((value) => ({
          value,
          label: METRICS[value].label,
          description: `HQ ${METRICS[value].does}`,
        }))}
        searchable={false}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Field
          label={METRICS[metric].unit}
          type="number"
          min="0"
          step="0.1"
          value={threshold}
          onChange={(e) => setThreshold(e.target.value)}
        />
        <Field
          label={`After spending, in ${hub.currency}`}
          type="number"
          min="0"
          value={spend}
          onChange={(e) => setSpend(e.target.value)}
        />
      </div>
      {isCampaign && (
        <div className="flex flex-wrap gap-1.5">
          {READ.map((p) => (
            <Pill
              key={p}
              on={platforms.includes(p)}
              accent={PLATFORM_BY_ID[p].accent}
              onClick={() =>
                setPlatforms((now) =>
                  now.includes(p) ? now.filter((x) => x !== p) : [...now, p],
                )
              }
            >
              {PLATFORM_BY_ID[p].short}
            </Pill>
          ))}
        </div>
      )}
    </FormDialog>
  );
}
