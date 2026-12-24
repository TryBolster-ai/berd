import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useMay } from "../../lib/permissions";
import {
  callHqServer,
  fetchVaultAudit,
  fetchVaultSecrets,
  type VaultAuditEntry,
  type VaultSecretMetadata,
} from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { errorMessage } from "../../workflows/fields";

const EMPTY = {
  handle: "",
  secretValue: "",
  allowedDomains: "",
  injectMode: "bearer",
  headerName: "Authorization",
};

/**
 * The secrets that belong to no app, such as one that a request of an agent needs.
 *
 * GitHub, AI accounts and file storage each used to have a button here. They are
 * connected in Apps now, and file storage on its own page, so there is one place for
 * each. A GitHub token saved here looked connected, and nothing in HQ sent it anywhere.
 *
 * Everybody sees what is stored, never the secrets themselves. Only an admin changes it.
 * The form used to be there for everybody, and somebody else was told "Removed" when the
 * server had refused.
 */
export function VaultPanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const mayChange = useMay("admin");
  const [secrets, setSecrets] = useState<VaultSecretMetadata[]>([]);
  const [audit, setAudit] = useState<VaultAuditEntry[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const { handle, injectMode, headerName, allowedDomains, secretValue } = form;
  const write = (part: Partial<typeof EMPTY>) =>
    setForm((now) => ({ ...now, ...part }));

  const refresh = useCallback(async () => {
    const [s, a] = await Promise.all([
      fetchVaultSecrets(controlPlaneUrl),
      fetchVaultAudit(controlPlaneUrl),
    ]);
    setSecrets(s);
    setAudit(a);
  }, [controlPlaneUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Says that it worked only when it did, and otherwise what the server says. */
  const change = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      await refresh();
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const name = handle.trim();
    // Another secret for the same thing. It used to be saved as a custom one whatever it
    // was, and an AI account whose key was renewed here was no longer connected.
    const known = secrets.find((s) =>
      [name, `vault://${name}`].includes(s.handle),
    );
    const saved = await change(
      () =>
        callHqServer(
          "POST",
          "/api/v1/vault/secrets",
          {
            handle: name,
            provider: known?.provider ?? "custom",
            injectMode,
            headerName,
            allowedDomains: allowedDomains
              .split(",")
              .map((d) => d.trim())
              .filter(Boolean),
            secretValue: secretValue.trim(),
          },
          controlPlaneUrl,
        ),
      `Encrypted & stored ${name}`,
    );
    if (saved) setForm(EMPTY);
  };

  return (
    <div className="space-y-4">
      {mayChange ? (
        <form
          className="b-card p-5 space-y-3 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="b-h text-sm">
            Encrypt &amp; store real credential (AES-256-GCM)
          </div>
          <p style={{ color: "var(--b-pitch-500)" }}>
            For secrets that belong to no app. GitHub, AI accounts, file storage
            and the others are connected in Apps.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={handle}
              onChange={(e) => write({ handle: e.target.value })}
              placeholder="vault://handle-name"
              className="b-input px-2.5 py-1.5 text-xs"
              style={{ fontFamily: "var(--b-font-mono)" }}
            />
            <input
              type="password"
              value={secretValue}
              onChange={(e) => write({ secretValue: e.target.value })}
              autoComplete="off"
              placeholder="Secret / API key (encrypted at rest, never echoed)"
              className="b-input px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              value={allowedDomains}
              onChange={(e) => write({ allowedDomains: e.target.value })}
              placeholder="Allowlisted domains (comma-separated)"
              className="b-input px-2.5 py-1.5 text-xs"
            />
            <div className="flex gap-2">
              <select
                value={injectMode}
                onChange={(e) => write({ injectMode: e.target.value })}
                className="b-input px-2 py-1.5 text-xs"
              >
                <option value="bearer">Bearer token</option>
                <option value="header">Custom header</option>
                <option value="query">Query param</option>
                <option value="basic">Basic auth</option>
              </select>
              <input
                type="text"
                value={headerName}
                onChange={(e) => write({ headerName: e.target.value })}
                placeholder="Header / param name"
                className="b-input flex-1 px-2 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy || !handle.trim() || !secretValue.trim()}
              className="b-btn b-btn-bolster"
            >
              Encrypt &amp; save to Vault
            </button>
          </div>
        </form>
      ) : (
        <p className="b-card p-5 text-sm">
          Only an admin can add, replace or remove secrets.
        </p>
      )}

      {/* Stored encrypted secrets (metadata only) */}
      <div
        className="b-card divide-y text-xs"
        style={{ borderColor: "var(--b-pitch-200)" }}
      >
        <div className="px-4 py-2.5 flex items-center justify-between">
          <span className="b-h text-sm">
            Encrypted Vault handles ({secrets.length})
          </span>
          <span style={{ color: "var(--b-pitch-500)" }}>
            Zero plaintext exposure
          </span>
        </div>
        {secrets.length === 0 ? (
          <div className="p-4" style={{ color: "var(--b-pitch-500)" }}>
            No secrets are stored here yet.
          </div>
        ) : (
          secrets.map((s) => (
            <div
              key={s.handle}
              className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <div
                  className="font-medium"
                  style={{
                    fontFamily: "var(--b-font-mono)",
                    color: "var(--b-pitch)",
                  }}
                >
                  {s.handle}
                </div>
                <div style={{ color: "var(--b-pitch-500)" }}>
                  {s.provider} · {s.injectMode} ({s.headerName}) · domains:{" "}
                  {s.allowedDomains.join(", ") || "none"}
                </div>
              </div>
              {mayChange && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void change(
                      () =>
                        callHqServer(
                          "DELETE",
                          `/api/v1/vault/secrets?handle=${encodeURIComponent(s.handle)}`,
                          undefined,
                          controlPlaneUrl,
                        ),
                      `Removed ${s.handle}`,
                    )
                  }
                  className="b-btn b-btn-ghost"
                >
                  Delete
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Vault Audit Log */}
      {audit.length > 0 && (
        <div
          className="b-card divide-y text-xs"
          style={{ borderColor: "var(--b-pitch-200)" }}
        >
          <div className="px-4 py-2.5 b-h text-sm">
            Zero-context Vault audit log
          </div>
          {audit.slice(0, 8).map((entry) => (
            <div
              key={entry.id}
              className="px-4 py-2 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <span
                  className="font-medium"
                  style={{ fontFamily: "var(--b-font-mono)" }}
                >
                  {entry.handle}
                </span>{" "}
                · {entry.action} — {entry.detail}
              </div>
              <span style={{ color: "var(--b-pitch-500)" }}>
                {entry.actorId} ·{" "}
                {new Date(entry.createdAt).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
