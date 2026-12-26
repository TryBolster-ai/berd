import { useState } from "react";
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
  const [config, setConfig] = useState<Record<string, string>>({});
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
      <SecretInputs form={form} value={secrets} onChange={setSecrets} />
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

/** The secrets of an app. They go straight to the vault and are never shown again, here
    or to an agent. */
export function SecretInputs({
  form,
  value,
  onChange,
}: {
  form: AppForm;
  value: SecretInput;
  onChange: (next: SecretInput) => void;
}) {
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
