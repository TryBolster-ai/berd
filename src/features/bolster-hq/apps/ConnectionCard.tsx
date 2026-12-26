import { type ReactNode, useState } from "react";
import { CopyField } from "../components/CopyField";
import { Pill } from "../components/Pill";
import { inSentence, listed } from "../lib/words";
import { day, usePersonName } from "../products/parts";
import { ErrorText, errorMessage } from "../workflows/fields";
import { SecretInputs } from "./ConnectForm";
import { connectionState } from "./market";
import { pagesLost } from "./needs";
import {
  SubscriptionConnect,
  supportsSubscriptionConnect,
} from "./SubscriptionConnect";
import type { AppAddress, AppConnection, OutsideApp } from "./types";
import { appsApi, type Connected, type SecretInput, useApps } from "./useApps";

/** One connection of an app: whether it works, where the app sends things, and for an
    admin a new secret or the end of it. */
export function ConnectionCard({
  app,
  connection,
  made,
  mayChange,
}: {
  app: OutsideApp;
  connection: AppConnection;
  /** Just connected, so what HQ made for it can still be shown. */
  made?: Connected;
  mayChange: boolean;
}) {
  const nameOf = usePersonName();
  const { name, note, addresses, createdAt, createdBy, usedAt } = connection;
  const facts = [
    createdAt &&
      `Connected ${day(createdAt)}${createdBy ? ` by ${nameOf(createdBy)}` : ""}`,
    usedAt && `last sent something ${day(usedAt)}`,
  ].filter(Boolean);
  const { text, ...look } = connectionState(connection);
  return (
    <li
      className="p-4 rounded-(--b-radius) space-y-3 text-sm"
      style={{ border: "1px solid var(--b-line-card)" }}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex-1 min-w-40">
          <p
            className="font-medium break-words"
            style={{ color: "var(--b-pitch)" }}
          >
            {name}
          </p>
          {facts.length > 0 && <Small>{facts.join(" · ")}</Small>}
        </div>
        <Pill {...look}>{text}</Pill>
      </div>
      {note && <p>{note}</p>}
      {made && <OnceOnly made={made} />}
      {addresses.length > 0 && (
        <details open={Boolean(made) || connection.status === "waiting"}>
          <summary
            className="cursor-pointer font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Where {app.name} sends things
          </summary>
          <div className="mt-3 space-y-4">
            {addresses.map((address) => (
              <Address key={address.url} address={address} />
            ))}
          </div>
        </details>
      )}
      {connection.fixed ? (
        <Small>
          It is set where HQ's server is started, so it is changed there and not
          here.
        </Small>
      ) : (
        mayChange && <Actions app={app} connection={connection} />
      )}
    </li>
  );
}

/** The secret that HQ made for a connection, if it made one. */
export function OnceOnly({
  made: { secret, secretName },
}: {
  made: Connected;
}) {
  if (!secret) return null;
  return (
    <div className="space-y-1.5">
      <p className="font-medium" style={{ color: "var(--b-pitch)" }}>
        {secretName}
      </p>
      <CopyField label={secretName} value={secret} />
      <Small>Copy this now. It is not shown again.</Small>
    </div>
  );
}

const Small = ({ children }: { children: ReactNode }) => (
  <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
    {children}
  </p>
);

function Address({ address }: { address: AppAddress }) {
  const { name, url, help, example } = address;
  return (
    <div className="space-y-1.5">
      <p>{name}</p>
      <CopyField label={name} value={url} />
      {example !== undefined && (
        <pre
          className="text-xs p-3 rounded-(--b-radius) overflow-x-auto b-scroll"
          style={{
            fontFamily: "var(--b-font-mono)",
            background: "var(--b-page)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          {`POST\nAuthorization: Bearer <key>\n\n${JSON.stringify(example, null, 2)}`}
        </pre>
      )}
      {help && <Small>{help}</Small>}
    </div>
  );
}

function Actions({
  app,
  connection,
}: {
  app: OutsideApp;
  connection: AppConnection;
}) {
  const [doing, setDoing] = useState<"change" | "disconnect" | null>(null);
  const [secrets, setSecrets] = useState<SecretInput>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { form } = app;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      setSecrets({});
      setDoing(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  if (!doing)
    return (
      <div className="flex flex-wrap gap-2">
        {/* A key that HQ made is replaced by connecting again. */}
        {form?.secret && (
          <button
            type="button"
            onClick={() => setDoing("change")}
            className="b-btn b-btn-secondary"
          >
            Replace {inSentence(form.secret.label)}
          </button>
        )}
        <button
          type="button"
          onClick={() => setDoing("disconnect")}
          className="b-btn b-btn-ghost"
          style={{ color: "var(--b-danger-ink)" }}
        >
          Disconnect
        </button>
      </div>
    );
  const lost = pagesLost(useApps.getState().apps, app.id, connection.id);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() =>
          doing === "change"
            ? appsApi.change(app.id, connection.id, secrets)
            : appsApi.disconnect(app.id, connection.id),
        );
      }}
    >
      {doing === "change" && form ? (
        <div className="space-y-3">
          {supportsSubscriptionConnect(app.id) && (
            <SubscriptionConnect
              appId={app.id}
              onConnected={() => {
                setSecrets({});
                setDoing(null);
              }}
            />
          )}
          <SecretInputs
            appId={app.id}
            form={form}
            value={secrets}
            onChange={setSecrets}
          />
        </div>
      ) : (
        <p>
          {lost.length > 0
            ? `${listed(lost)} cannot work without it.`
            : "What uses this connection stops working."}{" "}
          Disconnect it?
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy}
          className={`b-btn ${doing === "change" ? "b-btn-bolster" : "b-btn-secondary"}`}
          style={
            doing === "change" ? undefined : { color: "var(--b-danger-ink)" }
          }
        >
          {doing === "change" ? "Save" : "Disconnect"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setDoing(null);
            setError("");
          }}
          className="b-btn b-btn-ghost"
        >
          {doing === "change" ? "Cancel" : "Keep it"}
        </button>
      </div>
    </form>
  );
}
