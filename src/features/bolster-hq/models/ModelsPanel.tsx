import { useState } from "react";
import { openApp } from "../apps/useApps";
import { FaIcon } from "../components/FaIcon";
import { useMay } from "../lib/permissions";
import { ErrorText, errorMessage } from "../workflows/fields";
import {
  AgentModelPicker,
  AgentModelNotice,
  ModelNotice,
  ProviderModelPicker,
  useLoadModels,
} from "./ModelPicker";
import type { ModelProvider } from "./types";
import { modelApi, useModels } from "./useModels";

/* Which AI model HQ uses. The choices come from each provider, so a new model
   appears by itself and a retired one is replaced. */
export function ModelsPanel() {
  const providers = useModels((s) => s.providers);
  const loadError = useLoadModels();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const connected = providers.filter((p) => p.connected);

  const check = async () => {
    setChecking(true);
    setError("");
    try {
      await modelApi.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="b-card p-5 space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="b-h text-base mr-auto">Models</h2>
        {connected.length > 0 && (
          <button
            type="button"
            onClick={() => void check()}
            disabled={checking}
            className="b-btn b-btn-secondary"
          >
            <FaIcon name="refresh" className="w-3.5 h-3.5" spin={checking} />
            Check for new models
          </button>
        )}
      </div>
      <p className="text-sm" style={{ color: "var(--b-pitch-500)" }}>
        {connected.length > 1
          ? `HQ uses ${connected[0].label} first. An agent can have its own model.`
          : "HQ checks each day which models your accounts can use."}
      </p>
      <ErrorText>{loadError || error}</ErrorText>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {providers.map((p) => (
          <ProviderModel key={p.id} provider={p} />
        ))}
      </div>
      {connected.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="mr-auto">Customize, which writes mods</span>
          <AgentModelPicker agentId="mod-writer" name="Customize" />
          <AgentModelNotice agentId="mod-writer" />
        </div>
      )}
    </section>
  );
}

function ProviderModel({ provider }: { provider: ModelProvider }) {
  const mayConnect = useMay("admin");
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
        {provider.label}
      </h3>
      {provider.connected ? (
        <>
          <ProviderModelPicker provider={provider} />
          <ModelNotice state={provider} />
          {provider.error && (
            <ErrorText>Could not check for models. {provider.error}.</ErrorText>
          )}
          {provider.checkedAt && (
            <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              Checked {new Date(provider.checkedAt).toLocaleString()}
            </p>
          )}
        </>
      ) : (
        // Everyone sees which are connected, and an admin connects them.
        mayConnect && (
          <button
            type="button"
            onClick={() => openApp(provider.id)}
            aria-label={`Connect ${provider.label}`}
            className="b-btn b-btn-secondary"
          >
            Connect
          </button>
        )
      )}
    </div>
  );
}
