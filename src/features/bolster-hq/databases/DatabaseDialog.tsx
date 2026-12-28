import { useState } from "react";
import { HqDialog } from "../components/HqDialog";
import { Btn, Choose, Input, Switch, Textarea } from "../ui";
import { DB_ENGINE_LABELS, type DbEngine, type HqDatabase } from "./types";
import { databaseApi, openDatabase } from "./useDatabases";

const ENGINE_OPTIONS = (Object.keys(DB_ENGINE_LABELS) as DbEngine[]).map(
  (engine) => ({
    value: engine,
    label: DB_ENGINE_LABELS[engine],
    description:
      engine === "mysql"
        ? "MySQL / MariaDB"
        : engine === "postgres"
          ? "PostgreSQL"
          : engine === "dynamodb"
            ? "AWS DynamoDB (tables, Scan, PartiQL)"
            : engine === "redis"
              ? "In-memory key-value store"
              : "Local SQLite file",
  }),
);

export function DatabaseDialog({
  existing,
  onClose,
  onAdded,
}: {
  existing?: HqDatabase;
  onClose: () => void;
  onAdded?: (id: string) => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [engine, setEngine] = useState<DbEngine>(existing?.engine ?? "mysql");
  const [host, setHost] = useState(existing?.config.host ?? "");
  const [port, setPort] = useState(
    String(
      existing?.config.port ??
        (engine === "postgres" ? 5432 : engine === "redis" ? 6379 : 3306),
    ),
  );
  const [database, setDatabase] = useState(existing?.config.database ?? "");
  const [username, setUsername] = useState(existing?.config.username ?? "");
  const [password, setPassword] = useState("");
  const [ssl, setSsl] = useState(Boolean(existing?.config.ssl));
  const [region, setRegion] = useState(existing?.config.region ?? "us-east-1");
  const [endpoint, setEndpoint] = useState(existing?.config.endpoint ?? "");
  const [awsAccessKeyId, setAwsAccessKeyId] = useState("");
  const [awsSecretAccessKey, setAwsSecretAccessKey] = useState("");
  const [dbIndex, setDbIndex] = useState(String(existing?.config.dbIndex ?? 0));
  const [filePath, setFilePath] = useState(existing?.config.filePath ?? "");
  const [readOnly, setReadOnly] = useState(Boolean(existing?.config.readOnly));
  const [isPrivate, setIsPrivate] = useState(
    (existing?.visibility ?? "private") === "private",
  );
  const [tunnelEnabled, setTunnelEnabled] = useState(
    Boolean(existing?.config.sshTunnel?.enabled),
  );
  const [sshHost, setSshHost] = useState(
    existing?.config.sshTunnel?.host ?? "",
  );
  const [sshPort, setSshPort] = useState(
    String(existing?.config.sshTunnel?.port ?? 22),
  );
  const [sshUsername, setSshUsername] = useState(
    existing?.config.sshTunnel?.username ?? "",
  );
  const [sshPassword, setSshPassword] = useState("");
  const [sshPrivateKey, setSshPrivateKey] = useState("");
  const [error, setError] = useState("");

  const save = async () => {
    setError("");
    if (!name.trim()) {
      setError("Give this database connection a name.");
      return;
    }
    const config = {
      ...(engine === "mysql" || engine === "postgres" || engine === "redis"
        ? {
            host: host.trim(),
            port: Number(port) || undefined,
            username: username.trim() || undefined,
            ssl,
          }
        : {}),
      ...(engine === "mysql" || engine === "postgres"
        ? { database: database.trim() }
        : {}),
      ...(engine === "redis" ? { dbIndex: Number(dbIndex) || 0 } : {}),
      ...(engine === "dynamodb"
        ? {
            region: region.trim() || "us-east-1",
            endpoint: endpoint.trim() || undefined,
          }
        : {}),
      ...(engine === "sqlite" ? { filePath: filePath.trim() } : {}),
      readOnly,
      ...(tunnelEnabled
        ? {
            sshTunnel: {
              enabled: true,
              host: sshHost.trim(),
              port: Number(sshPort) || 22,
              username: sshUsername.trim(),
            },
          }
        : {}),
    };
    const secrets: Record<string, string> = {};
    if (password) secrets.password = password;
    if (awsAccessKeyId) secrets.awsAccessKeyId = awsAccessKeyId;
    if (awsSecretAccessKey) secrets.awsSecretAccessKey = awsSecretAccessKey;
    if (sshPassword) secrets.sshPassword = sshPassword;
    if (sshPrivateKey) secrets.sshPrivateKey = sshPrivateKey;

    try {
      const saved = existing
        ? await databaseApi.update(existing.id, {
            name: name.trim(),
            engine,
            config,
            ...(Object.keys(secrets).length ? { secrets } : {}),
            visibility: isPrivate ? "private" : "company",
          })
        : await databaseApi.create({
            name: name.trim(),
            engine,
            config,
            secrets,
            visibility: isPrivate ? "private" : "company",
          });
      if (!existing) onAdded?.(saved.id);
      openDatabase(saved.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <HqDialog
      title={existing ? `Edit ${existing.name}` : "Add a database"}
      wide
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn severity="bolster" action={save}>
            {existing ? "Save changes" : "Connect database"}
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Connection name"
            placeholder="cost-certified"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Choose
            label="Database engine"
            value={engine}
            searchable={false}
            options={ENGINE_OPTIONS}
            onChange={(v) => {
              if (!v) return;
              setEngine(v);
              if (v === "mysql") setPort("3306");
              else if (v === "postgres") setPort("5432");
              else if (v === "redis") setPort("6379");
            }}
          />
        </div>

        {(engine === "mysql" ||
          engine === "postgres" ||
          engine === "redis") && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                label="Host"
                placeholder="db.example.com"
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
            </div>
            <Input
              label="Port"
              align="right"
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
            {(engine === "mysql" || engine === "postgres") && (
              <Input
                label="Database"
                placeholder="cost_certified"
                value={database}
                onChange={(e) => setDatabase(e.target.value)}
              />
            )}
            {engine === "redis" && (
              <Input
                label="DB index"
                align="right"
                value={dbIndex}
                onChange={(e) => setDbIndex(e.target.value)}
              />
            )}
            <Input
              label="Username"
              placeholder={engine === "redis" ? "default (optional)" : "root"}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <Input
              label="Password"
              type="password"
              placeholder={existing?.hasSecrets ? "•••••••• (unchanged)" : ""}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}

        {engine === "dynamodb" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="AWS region"
              placeholder="us-east-1"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
            />
            <Input
              label="Custom endpoint (optional)"
              placeholder="http://localhost:8000"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
            />
            <Input
              label="AWS Access Key ID"
              placeholder={
                existing?.hasSecrets
                  ? "•••••••• (unchanged)"
                  : "Optional if IAM role"
              }
              value={awsAccessKeyId}
              onChange={(e) => setAwsAccessKeyId(e.target.value)}
            />
            <Input
              label="AWS Secret Access Key"
              type="password"
              placeholder={existing?.hasSecrets ? "•••••••• (unchanged)" : ""}
              value={awsSecretAccessKey}
              onChange={(e) => setAwsSecretAccessKey(e.target.value)}
            />
          </div>
        )}

        {engine === "sqlite" && (
          <Input
            label="SQLite file path on HQ server"
            placeholder="/path/to/database.db"
            value={filePath}
            onChange={(e) => setFilePath(e.target.value)}
          />
        )}

        <div className="flex flex-wrap gap-6 pt-1">
          {(engine === "mysql" ||
            engine === "postgres" ||
            engine === "redis") && (
            <Switch checked={ssl} onChange={setSsl} label="Use TLS / SSL" />
          )}
          <Switch
            checked={readOnly}
            onChange={setReadOnly}
            label="Read-only mode"
            description="Block INSERT, UPDATE, DELETE, DROP, and write commands"
          />
          <Switch
            checked={isPrivate}
            onChange={setIsPrivate}
            label="Private (invite only)"
            description="Only you and people you explicitly add can see or query this database"
          />
        </div>

        {(engine === "mysql" ||
          engine === "postgres" ||
          engine === "redis") && (
          <div
            className="pt-3 space-y-3"
            style={{ borderTop: "1px solid var(--b-line-card)" }}
          >
            <Switch
              checked={tunnelEnabled}
              onChange={setTunnelEnabled}
              label="Connect through an SSH tunnel / bastion"
            />
            {tunnelEnabled && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <Input
                    label="SSH host"
                    placeholder="bastion.example.com"
                    value={sshHost}
                    onChange={(e) => setSshHost(e.target.value)}
                  />
                </div>
                <Input
                  label="SSH port"
                  align="right"
                  value={sshPort}
                  onChange={(e) => setSshPort(e.target.value)}
                />
                <Input
                  label="SSH username"
                  placeholder="ec2-user"
                  value={sshUsername}
                  onChange={(e) => setSshUsername(e.target.value)}
                />
                <div className="sm:col-span-2">
                  <Input
                    label="SSH password (optional if using key)"
                    type="password"
                    value={sshPassword}
                    onChange={(e) => setSshPassword(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Textarea
                    label="SSH private key (PEM)"
                    rows={3}
                    placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                    value={sshPrivateKey}
                    onChange={(e) => setSshPrivateKey(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="text-xs" style={{ color: "var(--b-danger-ink)" }}>
            {error}
          </p>
        )}
      </div>
    </HqDialog>
  );
}
