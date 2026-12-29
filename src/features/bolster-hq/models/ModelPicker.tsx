import { useEffect, useMemo, useRef, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import {
  type SubscriptionQuotaRecord,
  useGovernanceStore,
} from "../store/useGovernanceStore";
import { Badge, Choose, type ChooseOption } from "../ui";
import { ErrorText, errorMessage } from "../workflows/fields";
import type { ModelInUse, ModelProvider, PickedModel } from "./types";
import { modelApi, useModels } from "./useModels";

const labelOf = (model: ModelProvider["models"][number]) =>
  [
    model.name,
    model.retiring && "(retiring)",
    // Most preview models already say so in their name.
    model.preview && !/preview/i.test(model.name) && "(preview)",
  ]
    .filter(Boolean)
    .join(" ");

/** Compact circular SVG quota ring used in the composer pill and model selector. */
export function QuotaRing({
  pct,
  size = 16,
  strokeWidth = 2.25,
  title,
}: {
  pct: number;
  size?: number;
  strokeWidth?: number;
  title?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const dash = circ - (clamped / 100) * circ;
  const tone =
    clamped >= 85
      ? "var(--b-danger-ink)"
      : clamped >= 65
        ? "var(--b-orange-900)"
        : "var(--b-blueprint)";
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-label={title ?? `${clamped}% quota used`}
      className="shrink-0 -rotate-90"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--b-cement-300)"
        strokeWidth={strokeWidth}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={tone}
        strokeWidth={strokeWidth}
        strokeDasharray={circ}
        strokeDashoffset={dash}
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Loads the models once a screen that shows them opens. */
export function useLoadModels() {
  const [error, setError] = useState("");
  useEffect(() => {
    modelApi.load().catch((err) => setError(errorMessage(err)));
  }, []);
  return error;
}

/* Loads each time the agents open, so signing in on another Settings page is
   enough to make the pickers appear. */
export function AgentModelsLoader() {
  return <ErrorText>{useLoadModels()}</ErrorText>;
}

/** Says when a model has been replaced, or soon will be. */
export function ModelNotice({ state }: { state: ModelInUse }) {
  const { picked, missing, using } = state;
  if (missing && picked)
    return (
      <ErrorText>
        {picked.name} is no longer available. Using {using.name} instead.
      </ErrorText>
    );
  if (!using.retiring) return null;
  const date = using.retiresAt
    ? ` on ${new Date(using.retiresAt).toLocaleDateString(undefined, { dateStyle: "long", timeZone: "UTC" })}`
    : " soon";
  return (
    <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
      {using.name} is being retired{date}. HQ will switch to another model then.
    </p>
  );
}

/** Whether a picked model can no longer be used: its account was disconnected or stopped
    offering it. Not while an account has sent no list yet. */
export function isGone(providers: ModelProvider[], picked: PickedModel) {
  if (!providers.length) return false;
  const from = providers.find((p) => p.id === picked.provider);
  return (
    !from ||
    (from.models.length > 0 &&
      !from.models.some((m) => m.id === picked.model.id))
  );
}

const modelOptionId = ({ provider, model }: PickedModel) =>
  `${provider}/${model.id}`;

/** Any model of the AI accounts given, rendered with Bolster Choose + live subscription quota rings.
    Replaces the old raw native `<select>` so model selection matches Release 1010 across Settings and Agents. */
export function ModelSelect({
  automaticLabel,
  value,
  providers,
  onChange,
  className,
  id,
  "aria-label": ariaLabel,
}: {
  automaticLabel: string;
  value: PickedModel | null;
  providers: ModelProvider[];
  onChange: (picked: PickedModel | null) => void;
  className?: string;
  id?: string;
  "aria-label"?: string;
}) {
  const quotas = useGovernanceStore((s) => s.quotas);
  const all = useMemo(
    () =>
      providers.flatMap((p) =>
        p.models.map((model) => ({
          provider: p.id,
          providerLabel: p.label,
          model,
        })),
      ),
    [providers],
  );
  const now = value ? modelOptionId(value) : "";

  const options = useMemo<ChooseOption<string>[]>(() => {
    const list: ChooseOption<string>[] = [
      {
        value: "",
        label: automaticLabel,
        description: "Uses HQ default model with automatic fallback",
        icon: "sparkles",
      },
    ];
    if (value && !all.some((m) => modelOptionId(m) === now)) {
      list.push({
        value: now,
        label: `${value.model.name}${isGone(providers, value) ? " (not available)" : ""}`,
        disabled: true,
      });
    }
    for (const item of all) {
      const quota = quotas[item.provider];
      list.push({
        value: modelOptionId(item),
        label: labelOf(item.model),
        description: quota
          ? `${item.providerLabel} · ${quota.planLabel} · 5h ${quota.pct5h}% · wk ${quota.pctWeek}%`
          : item.providerLabel,
        icon: "cpu",
      });
    }
    return list;
  }, [all, automaticLabel, now, providers, quotas, value]);

  return (
    <Choose
      id={id}
      aria-label={ariaLabel}
      options={options}
      value={now}
      placeholder={ariaLabel ?? automaticLabel}
      searchPlaceholder="Filter models…"
      searchable={options.length > 5}
      className={className}
      onChange={(nextVal) => {
        if (!nextVal) {
          onChange(null);
          return;
        }
        const hit = all.find((m) => modelOptionId(m) === nextVal);
        onChange(hit ? { provider: hit.provider, model: hit.model } : null);
      }}
      renderOption={(opt, selected) => {
        const providerId = opt.value.includes("/")
          ? opt.value.split("/")[0]
          : "";
        const quota = providerId ? quotas[providerId] : undefined;
        return (
          <>
            {quota ? (
              <QuotaRing
                pct={quota.pct5h}
                size={16}
                title={`${quota.planLabel}: ${quota.pct5h}% of 5h window`}
              />
            ) : (
              <FaIcon
                name={opt.icon ?? "sparkles"}
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: "var(--b-pitch-600)" }}
              />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{opt.label}</span>
              {opt.description && (
                <span
                  className="block truncate text-xs tabular-nums"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {opt.description}
                </span>
              )}
            </span>
            {selected && (
              <FaIcon
                name="check"
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: "var(--b-focus)" }}
              />
            )}
          </>
        );
      }}
    />
  );
}

/** A choice that HQ keeps itself, for one provider or one agent. */
function PickerSelect({
  label,
  automaticLabel,
  state,
  providerId,
  providers,
  agentId,
  className,
}: {
  label: string;
  automaticLabel: string;
  state: ModelInUse | undefined;
  providerId: string | undefined;
  providers: ModelProvider[];
  agentId?: string;
  className?: string;
}) {
  const [error, setError] = useState("");
  const picked = state?.picked;
  const choose = (next: PickedModel | null) => {
    setError("");
    modelApi
      .choose({
        agentId,
        provider: next?.provider ?? providerId,
        model: next?.model.id ?? null,
      })
      .catch((err) => setError(errorMessage(err)));
  };
  return (
    <>
      <ModelSelect
        aria-label={label}
        automaticLabel={automaticLabel}
        value={
          picked && providerId ? { provider: providerId, model: picked } : null
        }
        providers={providers}
        onChange={choose}
        className={className}
      />
      <ErrorText>{error}</ErrorText>
    </>
  );
}

/** The model everything uses with one provider. */
export function ProviderModelPicker({ provider }: { provider: ModelProvider }) {
  return (
    <PickerSelect
      label={`Model for ${provider.label}`}
      automaticLabel={`Automatic (${provider.automatic.name})`}
      state={provider}
      providerId={provider.id}
      providers={[provider]}
      className="w-full"
    />
  );
}

/** One agent's own model. Draws nothing until an AI account is connected. */
export function AgentModelPicker({
  agentId,
  name,
}: {
  agentId: string;
  name: string;
}) {
  const providers = useModels((s) => s.providers);
  const state = useModels((s) => s.agents[agentId]);
  const connected = providers.filter((p) => p.connected);
  if (connected.length === 0) return null;
  return (
    <PickerSelect
      label={`Model for ${name}`}
      automaticLabel="Same model as HQ"
      state={state}
      providerId={state?.provider}
      providers={connected}
      agentId={agentId}
      className="w-56"
    />
  );
}

export function AgentModelNotice({ agentId }: { agentId: string }) {
  const state = useModels((s) => s.agents[agentId]);
  return state ? <ModelNotice state={state} /> : null;
}

/** Inline composer pill displaying the active model and live 5h/Week subscription quota ring.
    Clicking opens a compact popover to inspect rolling subscription windows or switch models. */
export function ComposerModelPill({ agentId }: { agentId?: string }) {
  const providers = useModels((s) => s.providers);
  const agentState = useModels((s) =>
    agentId ? s.agents[agentId] : undefined,
  );
  const quotas = useGovernanceStore((s) => s.quotas);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  const connected = providers.filter((p) => p.connected);
  const activeProvider =
    (agentState?.provider
      ? connected.find((p) => p.id === agentState.provider)
      : undefined) ?? connected[0];
  const activeQuota: SubscriptionQuotaRecord | undefined =
    (activeProvider ? quotas[activeProvider.id] : undefined) ??
    quotas.anthropic ??
    Object.values(quotas)[0];
  const activeModelName =
    agentState?.using.name ?? activeProvider?.using.name ?? "Claude Sonnet";
  const pct5h = activeQuota?.pct5h ?? 34;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
        title={`Active model & rolling quota (${pct5h}% of 5h window)`}
        aria-expanded={open}
        className="h-7 px-2 rounded-full flex items-center gap-1.5 text-xs font-medium transition hover:bg-(--b-cement-200)"
        style={{
          background: open ? "var(--b-cement-200)" : "var(--b-cement-100)",
          color: "var(--b-pitch-700)",
        }}
      >
        <QuotaRing pct={pct5h} size={14} strokeWidth={2} />
        <span className="max-w-32 truncate">{activeModelName}</span>
        <span
          className="text-[11px] tabular-nums"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {pct5h}%
        </span>
      </button>

      {open && (
        <div
          className="absolute left-0 bottom-9 z-40 w-80 rounded-(--b-radius-card) p-3 space-y-3"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
            boxShadow: "var(--b-shadow-md, 0 10px 28px rgba(0,0,0,0.16))",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div
                className="text-xs font-medium"
                style={{ color: "var(--b-pitch)" }}
              >
                Model & subscription quota
              </div>
              <div
                className="text-[11px]"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Rolling 5-hour and weekly usage windows
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openSettings("subscriptions");
              }}
              className="text-xs font-medium hover:underline"
              style={{ color: "var(--b-blueprint)" }}
            >
              Manage
            </button>
          </div>

          {connected.length > 0 && (
            <PickerSelect
              label="Active model"
              automaticLabel={
                agentId ? "Same model as HQ" : `Automatic (${activeModelName})`
              }
              state={agentId ? agentState : activeProvider}
              providerId={activeProvider?.id}
              providers={connected}
              agentId={agentId}
              className="w-full"
            />
          )}

          <div className="space-y-2">
            {Object.values(quotas).map((q) => (
              <div
                key={q.provider}
                className="p-2 rounded-(--b-radius-control) space-y-1.5"
                style={{ background: "var(--b-cement-100)" }}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className="font-medium truncate"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {q.planLabel}
                  </span>
                  <Badge tone={q.pct5h >= 80 ? "warn" : "plain"}>
                    Resets in {Math.max(1, Math.round(q.resetsInMinutes / 60))}h
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                  <div className="flex items-center gap-1.5">
                    <QuotaRing pct={q.pct5h} size={14} strokeWidth={2} />
                    <span style={{ color: "var(--b-pitch-600)" }}>
                      5h window · {q.pct5h}%
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <QuotaRing pct={q.pctWeek} size={14} strokeWidth={2} />
                    <span style={{ color: "var(--b-pitch-600)" }}>
                      Week · {q.pctWeek}%
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
