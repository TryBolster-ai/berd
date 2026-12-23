import { useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { copyToClipboard } from "../platform/bridge";
import { ErrorText, errorMessage, INPUT_CLASS, Labelled } from "./fields";
import type { Connection, Connector } from "./types";
import { useWorkflows, workflowApi } from "./useWorkflows";

/* Real links to outside tools, used by workflows. Secrets go straight to the
   vault and are never shown again, here or to agents. */
export function ConnectionsPanel() {
  const { connections, connectors, refresh } = useWorkflows();
  const [error, setError] = useState("");
  const [adding, setAdding] = useState<Connector | null>(null);

  useEffect(() => {
    refresh().catch((err) => setError(errorMessage(err)));
  }, [refresh]);

  return (
    <section className="b-card p-5 space-y-4">
      <div>
        <h2 className="b-h text-base">Workflow connections</h2>
        <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          Tools your workflows can use. Everyone in the workspace can use them.
        </p>
      </div>
      <ErrorText>{error}</ErrorText>
      {connections.map((c) => (
        <ConnectionRow
          key={c.id}
          connection={c}
          connector={connectors.find((k) => k.id === c.connectorId)}
          onError={setError}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        {connectors
          .filter((c) => c.connection)
          .map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.description}
              onClick={() => setAdding(c)}
              className="b-btn b-btn-secondary"
            >
              <FaIcon name="plus" className="w-3.5 h-3.5" />
              {c.name}
            </button>
          ))}
      </div>
      {adding && (
        <ConnectDialog connector={adding} onClose={() => setAdding(null)} />
      )}
    </section>
  );
}

function ConnectionRow({
  connection,
  connector,
  onError,
}: {
  connection: Connection;
  connector?: Connector;
  onError: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div
      className="p-3 rounded-(--b-radius) space-y-2 text-sm"
      style={{ border: "1px solid var(--b-line-card)" }}
    >
      <div className="flex items-center gap-2">
        <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
          {connection.name}
        </span>
        <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          {connector?.name}
        </span>
        <button
          type="button"
          onClick={() => {
            if (!confirming) return setConfirming(true);
            workflowApi
              .removeConnection(connection.id)
              .catch((err) => onError(errorMessage(err)));
          }}
          onBlur={() => setConfirming(false)}
          className="b-btn b-btn-ghost ml-auto"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {confirming ? "Workflows using it will fail. Remove?" : "Remove"}
        </button>
      </div>
      <CopyField label="Webhook address" value={connection.webhookUrl} />
      <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
        {connector?.connection?.webhookHelp}
      </p>
    </div>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <input
        type="text"
        readOnly
        value={value}
        aria-label={label}
        className="b-input flex-1 min-w-0 px-3 py-1.5 text-xs"
        style={{ fontFamily: "var(--b-font-mono)" }}
      />
      <button
        type="button"
        onClick={async () => setCopied(await copyToClipboard(value))}
        onBlur={() => setCopied(false)}
        className="b-btn b-btn-secondary"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function ConnectDialog({
  connector,
  onClose,
}: {
  connector: Connector;
  onClose: () => void;
}) {
  const spec = connector.connection;
  const [name, setName] = useState(connector.name);
  const [config, setConfig] = useState<Record<string, string>>({});
  const [secret, setSecret] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [error, setError] = useState("");
  const [made, setMade] = useState<{
    connection: Connection;
    webhookSecret: string | null;
  } | null>(null);
  if (!spec) return null;

  if (made) {
    return (
      <HqDialog
        title={`${connector.name} connected`}
        onClose={onClose}
        footer={
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-bolster"
          >
            Done
          </button>
        }
      >
        <div className="space-y-4 text-sm">
          <p>{spec.webhookHelp}</p>
          <div className="space-y-1.5">
            <div className="font-medium">Webhook address</div>
            <CopyField
              label="Webhook address"
              value={made.connection.webhookUrl}
            />
          </div>
          {made.webhookSecret && (
            <div className="space-y-1.5">
              <div className="font-medium">Webhook secret</div>
              <CopyField label="Webhook secret" value={made.webhookSecret} />
              <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
                Copy this now. It is not shown again.
              </p>
            </div>
          )}
        </div>
      </HqDialog>
    );
  }

  const connect = async () => {
    try {
      setMade(
        await workflowApi.createConnection({
          connectorId: connector.id,
          name,
          config,
          secret,
          webhookSecret,
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const secretInput = (value: string, onChange: (v: string) => void) => (
    <input
      type="password"
      autoComplete="off"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={INPUT_CLASS}
    />
  );

  return (
    <HqDialog
      title={`Connect ${connector.name}`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void connect()}
            className="b-btn b-btn-bolster"
          >
            Connect
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Labelled label="Name">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        {spec.fields.map((f) => (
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
        {spec.secret && (
          <Labelled
            label={spec.secret.label}
            optional={!spec.secret.required}
            help={spec.secret.help}
          >
            {secretInput(secret, setSecret)}
          </Labelled>
        )}
        {spec.webhookSecret && (
          <Labelled
            label={spec.webhookSecret.label}
            optional
            help={spec.webhookSecret.help}
          >
            {secretInput(webhookSecret, setWebhookSecret)}
          </Labelled>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
