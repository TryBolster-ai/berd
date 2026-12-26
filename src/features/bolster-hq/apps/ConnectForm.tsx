import { useState } from "react";
import { isTauriRuntime } from "../platform/bridge";
import {
  ErrorText,
  errorMessage,
  INPUT_CLASS,
  Labelled,
} from "../workflows/fields";
import {
  SubscriptionConnect,
  supportsSubscriptionConnect,
} from "./SubscriptionConnect";
import type { AppForm, OutsideApp } from "./types";
import { appsApi, type SecretInput } from "./useApps";

/** What connects an app. The button that sends it is in the footer of the window, and
    belongs to it by `id`. */
export function ConnectForm({
  id,
  app,
  form,
  onBusy,
  onConnected,
}: {
  id: string;
  app: OutsideApp;
  form: AppForm;
  onBusy: (busy: boolean) => void;
  onConnected: () => void;
}) {
  // The next one has to be named by a person. It used to get the name of the app again,
  // and then nobody could tell the two apart in a list.
  const another = app.connections.length > 0;
  const [name, setName] = useState(another ? "" : app.name);
  const supportsAuthScope =
    !supportsSubscriptionConnect(app.id) && app.id !== "github";
  const [config, setConfig] = useState<Record<string, string>>(
    supportsAuthScope ? { authScope: "company" } : {},
  );
  const [secrets, setSecrets] = useState<SecretInput>({});
  const [error, setError] = useState("");

  const connect = async () => {
    onBusy(true);
    setError("");
    try {
      await appsApi.connect(app.id, { name, config, ...secrets });
      onConnected();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      onBusy(false);
    }
  };
  return (
    <form
      id={id}
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void connect();
      }}
    >
      {/* With one connection only there is nothing to tell apart. */}
      {app.many && (
        <Labelled
          label="Name"
          help="So that you can tell it from another one later."
        >
          <input
            type="text"
            value={name}
            maxLength={60}
            required={another}
            onChange={(e) => setName(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
      )}
      {supportsSubscriptionConnect(app.id) && (
        <>
          <SubscriptionConnect appId={app.id} onConnected={onConnected} />
          <div className="flex items-center gap-3 text-xs">
            <div
              className="h-px flex-1"
              style={{ background: "var(--b-line-card)" }}
            />
            <span style={{ color: "var(--b-pitch-600)" }}>
              or connect with an API key
            </span>
            <div
              className="h-px flex-1"
              style={{ background: "var(--b-line-card)" }}
            />
          </div>
        </>
      )}
      {supportsAuthScope && (
        <Labelled
          label="Who can use this connection"
          help={
            (config.authScope ?? "company") === "company"
              ? "Company-wide: credentials are stored in Company Vault so everyone in HQ can access it."
              : "Individual: each person must sign in with their own account to access it."
          }
        >
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "company", label: "Company-wide (Vault)" },
                { id: "user", label: "Individual sign-in" },
              ] as const
            ).map((opt) => {
              const selected = (config.authScope ?? "company") === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setConfig((c) => ({ ...c, authScope: opt.id }))
                  }
                  className="rounded-(--b-radius) px-3 py-2 text-xs font-medium text-left transition"
                  style={
                    selected
                      ? {
                          background: "var(--b-selected-bg)",
                          color: "var(--b-pitch)",
                          border: "1px solid var(--b-focus)",
                        }
                      : {
                          background: "var(--b-cement-100)",
                          color: "var(--b-pitch-600)",
                          border: "1px solid var(--b-line-card)",
                        }
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </Labelled>
      )}
      {form.fields.map((f) => (
        <Labelled key={f.key} label={f.label} optional={!f.required}>
          <input
            type="text"
            value={config[f.key] ?? ""}
            placeholder={f.placeholder}
            onChange={(e) =>
              setConfig((c) => ({ ...c, [f.key]: e.target.value }))
            }
            className={INPUT_CLASS}
          />
        </Labelled>
      ))}
      <SecretInputs
        appId={app.id}
        form={form}
        value={secrets}
        onChange={setSecrets}
      />
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

/** The secrets of an app. They go straight to the vault and are never shown again, here
    or to an agent. */
export function SecretInputs({
  appId,
  form,
  value,
  onChange,
}: {
  appId?: string;
  form: AppForm;
  value: SecretInput;
  onChange: (next: SecretInput) => void;
}) {
  const [ghImporting, setGhImporting] = useState(false);
  const [ghMessage, setGhMessage] = useState("");
  const [ghError, setGhError] = useState("");

  const importLocalGhToken = async () => {
    setGhImporting(true);
    setGhMessage("");
    setGhError("");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const token = await invoke<string>("hq_read_local_github_token");
      onChange({ ...value, secret: token });
      setGhMessage(
        "Loaded your Mac's GitHub login (includes private org repos) — click Save / Connect below.",
      );
    } catch (err) {
      setGhError(errorMessage(err));
    } finally {
      setGhImporting(false);
    }
  };

  return (["secret", "webhookSecret"] as const).map((key) => {
    const spec = form[key];
    return (
      spec && (
        <Labelled
          key={key}
          label={spec.label}
          optional={!spec.required}
          help={spec.help}
        >
          {key === "secret" && appId === "github" && isTauriRuntime() && (
            <div className="mb-2 space-y-1.5">
              <button
                type="button"
                disabled={ghImporting}
                onClick={() => void importLocalGhToken()}
                className="b-btn b-btn-secondary text-xs"
              >
                {ghImporting
                  ? "Reading GitHub login…"
                  : "Use GitHub login from this Mac (includes private repos)"}
              </button>
              {ghMessage && (
                <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
                  {ghMessage}
                </p>
              )}
              <ErrorText>{ghError}</ErrorText>
            </div>
          )}
          <input
            type="password"
            autoComplete="off"
            data-start-here={key === "secret" || undefined}
            value={value[key] ?? ""}
            onChange={(e) => onChange({ ...value, [key]: e.target.value })}
            className={INPUT_CLASS}
          />
        </Labelled>
      )
    );
  });
}
