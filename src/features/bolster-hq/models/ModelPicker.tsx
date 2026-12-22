import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { ErrorText, errorMessage } from "../workflows/fields";
import type { ModelInUse, ModelProvider } from "./types";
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

function ModelOptions({ provider }: { provider: ModelProvider }) {
  return provider.models.map((m) => (
    <option key={m.id} value={`${provider.id}/${m.id}`}>
      {labelOf(m)}
    </option>
  ));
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
  const value = picked ? `${providerId}/${picked.id}` : "";
  const listed = providers.some(
    (p) => p.id === providerId && p.models.some((m) => m.id === picked?.id),
  );
  const choose = (next: string) => {
    setError("");
    // A model id may itself contain a slash. A provider id never does.
    const slash = next.indexOf("/");
    modelApi
      .choose({
        agentId,
        provider: next ? next.slice(0, slash) : providerId,
        model: next ? next.slice(slash + 1) : null,
      })
      .catch((err) => setError(errorMessage(err)));
  };
  return (
    <>
      <select
        value={value}
        onChange={(e) => choose(e.target.value)}
        aria-label={label}
        className={cn("b-input", className)}
      >
        <option value="">{automaticLabel}</option>
        {picked && !listed && (
          // Still in use when its provider has sent no list yet.
          <option value={value} disabled>
            {picked.name}
            {state?.missing || !providers.some((p) => p.id === providerId)
              ? " (not available)"
              : ""}
          </option>
        )}
        {providers.length === 1 ? (
          <ModelOptions provider={providers[0]} />
        ) : (
          providers.map((p) => (
            <optgroup key={p.id} label={p.label}>
              <ModelOptions provider={p} />
            </optgroup>
          ))
        )}
      </select>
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
      className="w-full px-3 py-2 text-sm"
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
      className="px-2.5 py-1.5 text-xs"
    />
  );
}

export function AgentModelNotice({ agentId }: { agentId: string }) {
  const state = useModels((s) => s.agents[agentId]);
  return state ? <ModelNotice state={state} /> : null;
}
