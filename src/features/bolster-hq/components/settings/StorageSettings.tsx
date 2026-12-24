import { useState } from "react";
import { toast } from "sonner";
import { useMay } from "../../lib/permissions";
import { type BlobStoreStatus, callHqServer } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import {
  ErrorText,
  errorMessage,
  INPUT_CLASS,
  Labelled,
} from "../../workflows/fields";

const FIELDS = [
  { key: "bucket", label: "Bucket", placeholder: "company-files" },
  {
    key: "region",
    label: "Region",
    placeholder: "us-east-1",
    help: "auto for Cloudflare R2",
  },
  {
    key: "endpoint",
    label: "Endpoint",
    placeholder: "https://…",
    help: "Only for Cloudflare R2, MinIO and others that are not Amazon",
  },
  { key: "prefix", label: "Folder in the bucket", placeholder: "bolster-hq/" },
] as const;
const KEYS = [
  { key: "accessKeyId", label: "Access key ID" },
  { key: "secretAccessKey", label: "Secret access key" },
] as const;

type Config = Record<(typeof FIELDS)[number]["key"], string>;
type Keys = Record<(typeof KEYS)[number]["key"], string>;

/** What is saved. The server puts words in brackets where nothing is. */
const savedIn = (status: BlobStoreStatus | null): Config => {
  const said = (value = "") => (value.startsWith("(") ? "" : value);
  return {
    bucket: said(status?.bucket),
    region: status?.region || "us-east-1",
    endpoint: said(status?.endpoint),
    prefix: status?.prefix || "bolster-hq/",
  };
};

/**
 * Where HQ keeps files: a bucket and the two keys to it, sent and saved together. The
 * keys go to the vault on the server and are never shown again.
 *
 * The keys used to be entered on another page, under Vault, by names somebody had to
 * know. Apps sends people here to connect file storage, and nothing they could do here
 * connected it.
 *
 * Everybody sees where the files are. Only an admin changes it, and nobody does when it
 * is set where the server is started, because what is saved here would do nothing.
 */
export function StorageSettings({
  status,
  onSaved,
}: {
  status: BlobStoreStatus | null;
  onSaved: (status: BlobStoreStatus) => void;
}) {
  const mayChange = useMay("admin");
  // Only what somebody typed, so that a file stored meanwhile cannot take it away.
  const [typed, setTyped] = useState<Partial<Config & Keys>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saved = savedIn(status);
  const locked = status?.fixed
    ? "This is set where HQ's server is started, so it is changed there and not here."
    : !mayChange && "Only an admin can change where files are kept.";
  const write = (key: string, value: string) =>
    setTyped((now) => ({ ...now, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { accessKeyId, secretAccessKey, ...config } = typed;
      const next = await callHqServer<BlobStoreStatus>(
        "PUT",
        "/api/v1/blobs/config",
        {
          ...saved,
          ...config,
          // Left empty, the ones that are saved stay.
          ...(accessKeyId?.trim() && { accessKeyId: accessKeyId.trim() }),
          ...(secretAccessKey?.trim() && {
            secretAccessKey: secretAccessKey.trim(),
          }),
        },
        useBolsterHqStore.getState().controlPlaneUrl,
      );
      setTyped({});
      onSaved(next);
      toast.success(
        next.s3Configured ? `Files are kept in ${next.bucket} now` : "Saved",
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {FIELDS.map(({ key, label, placeholder, ...more }) => (
          <Labelled key={key} label={label} {...more}>
            <input
              type="text"
              value={typed[key] ?? saved[key]}
              placeholder={locked ? undefined : placeholder}
              readOnly={Boolean(locked)}
              onChange={(e) => write(key, e.target.value)}
              className={INPUT_CLASS}
            />
          </Labelled>
        ))}
        {!locked &&
          KEYS.map(({ key, label }) => (
            <Labelled key={key} label={label}>
              <input
                type="password"
                autoComplete="off"
                value={typed[key] ?? ""}
                placeholder={
                  status?.s3Configured ? "Saved. Leave empty to keep it" : ""
                }
                onChange={(e) => write(key, e.target.value)}
                className={INPUT_CLASS}
              />
            </Labelled>
          ))}
      </div>
      {saved.bucket && !status?.s3Configured && (
        <p className="text-sm" style={{ color: "var(--b-orange-900)" }}>
          {status?.keysUnreadable
            ? "HQ cannot read this bucket's saved keys, so no file can be stored. Put both in again."
            : "This bucket's keys are missing, so files stay on HQ's own disk."}
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      {locked ? (
        <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
          {locked}
        </p>
      ) : (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy || !status}
            className="b-btn b-btn-bolster"
          >
            Save
          </button>
        </div>
      )}
    </form>
  );
}
