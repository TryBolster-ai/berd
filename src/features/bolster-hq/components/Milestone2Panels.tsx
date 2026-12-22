import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  type AiUsageSummary,
  type BlobRecord,
  type BlobStoreStatus,
  copyToClipboard,
  deleteBlob,
  deleteVaultSecret,
  fetchAiUsage,
  fetchBlobStatus,
  fetchBlobs,
  fetchIngestionEvents,
  fetchRoutineRuns,
  fetchVaultAudit,
  fetchVaultSecrets,
  openBlob,
  type IngestionEventRecord,
  ingestEmailApi,
  ingestMeetingApi,
  resolveControlPlaneBaseUrl,
  type RoutineRunRecord,
  saveVaultSecret,
  sweepExpiredBlobs,
  syncGitRepoApi,
  updateS3Config,
  uploadBlob,
  type VaultAuditEntry,
  type VaultSecretMetadata,
} from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { FaIcon } from "./FaIcon";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// =============================================================================
// 1. LIVE S3 / LOCAL BLOB STORE PANEL (`brain-blob://`)
// =============================================================================
export function BlobStoreLivePanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const [status, setStatus] = useState<BlobStoreStatus | null>(null);
  const [blobs, setBlobs] = useState<BlobRecord[]>([]);
  const [bucket, setBucket] = useState("");
  const [region, setRegion] = useState("us-east-1");
  const [endpoint, setEndpoint] = useState("");
  const [prefix, setPrefix] = useState("bolster-hq/");
  const [noteName, setNoteName] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const [st, list] = await Promise.all([
      fetchBlobStatus(controlPlaneUrl),
      fetchBlobs(controlPlaneUrl),
    ]);
    if (st) {
      setStatus(st);
      setBucket(st.bucket === "(local object store)" ? "" : st.bucket);
      setRegion(st.region || "us-east-1");
      setEndpoint(st.endpoint === "(AWS default)" ? "" : st.endpoint);
      setPrefix(st.prefix || "bolster-hq/");
    }
    setBlobs(list);
  }, [controlPlaneUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleSaveConfig = async () => {
    setBusy(true);
    const updated = await updateS3Config(
      { bucket, region, endpoint, prefix },
      controlPlaneUrl,
    );
    setBusy(false);
    if (updated) {
      setStatus(updated);
      toast.success(
        updated.s3Configured
          ? `Connected S3 bucket ${updated.bucket}`
          : "Saved S3 config (add vault://s3-access-key & vault://s3-secret-key in Vault to activate cloud S3)",
      );
    } else {
      toast.error("Failed to save S3 configuration");
    }
  };

  const handleFileUpload = async (file: File) => {
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 1) {
        bin += String.fromCharCode(bytes[i]);
      }
      const b64 = btoa(bin);
      const uploaded = await uploadBlob(
        {
          filename: file.name,
          contentBase64: b64,
          mimeType: file.type || "application/octet-stream",
          category: "artifact",
          retentionPolicy: "never",
        },
        controlPlaneUrl,
      );
      if (uploaded) {
        toast.success(`Stored ${uploaded.filename} -> ${uploaded.blobUri}`);
        await refresh();
      } else {
        toast.error("Blob upload failed");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleQuickUpload = async () => {
    if (!noteName.trim() || !noteBody.trim()) return;
    setBusy(true);
    const uploaded = await uploadBlob(
      {
        filename: noteName.trim().includes(".")
          ? noteName.trim()
          : `${noteName.trim()}.md`,
        contentText: noteBody,
        mimeType: "text/markdown; charset=utf-8",
        category: "artifact",
        retentionPolicy: "never",
      },
      controlPlaneUrl,
    );
    setBusy(false);
    if (uploaded) {
      setNoteName("");
      setNoteBody("");
      toast.success(`Archived -> ${uploaded.blobUri}`);
      await refresh();
    }
  };

  return (
    <div className="space-y-4">
      <div className="b-card p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="b-h text-sm">
              S3-compatible object store (brain-blob://)
            </div>
            <div style={{ color: "var(--b-pitch-500)" }}>
              {status
                ? `${status.mode === "s3" ? "Cloud S3 active" : "Local content-addressed store"} · ${status.blobCount} object(s) · ${formatBytes(status.totalBytes)}`
                : "Connecting to backend storage service…"}
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              const res = await sweepExpiredBlobs(controlPlaneUrl);
              if (res) {
                toast.success(
                  `Retention sweep complete: ${res.deleted} expired blob(s) purged`,
                );
                await refresh();
              }
            }}
            className="b-btn b-btn-secondary"
          >
            Run retention sweep
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={bucket}
            onChange={(e) => setBucket(e.target.value)}
            placeholder="S3 bucket (e.g., bolster-hq-media-prod)"
            className="b-input px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="Region (e.g., us-east-1 or auto for R2)"
            className="b-input px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            placeholder="Custom endpoint (optional: R2 / MinIO URL)"
            className="b-input px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            placeholder="Key prefix (e.g., bolster-hq/)"
            className="b-input px-2.5 py-1.5 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span style={{ color: "var(--b-pitch-500)" }}>
            Store keys in Vault as{" "}
            <code style={{ fontFamily: "var(--b-font-mono)" }}>
              vault://s3-access-key
            </code>{" "}
            &amp;{" "}
            <code style={{ fontFamily: "var(--b-font-mono)" }}>
              vault://s3-secret-key
            </code>{" "}
            (AWS SigV4).
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveConfig()}
            className="b-btn b-btn-bolster"
          >
            Save S3 config
          </button>
        </div>
      </div>

      {/* Upload artifact blob */}
      <div className="b-card p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="b-h text-sm">Upload blob to archive</div>
          <label className="b-btn b-btn-secondary cursor-pointer">
            <FaIcon name="plus" className="w-3 h-3" />
            <span>Choose file</span>
            <input
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileUpload(file);
                e.currentTarget.value = "";
              }}
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={noteName}
            onChange={(e) => setNoteName(e.target.value)}
            placeholder="Filename (e.g., q1-architecture.md)"
            className="b-input flex-1 min-w-[160px] px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
            placeholder="Quick text / markdown payload…"
            className="b-input flex-[2] min-w-[200px] px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={busy || !noteName.trim() || !noteBody.trim()}
            onClick={() => void handleQuickUpload()}
            className="b-btn b-btn-primary"
          >
            Archive blob
          </button>
        </div>
      </div>

      {/* Live Stored Blobs Table */}
      <div
        className="b-card divide-y text-xs"
        style={{ borderColor: "var(--b-pitch-200)" }}
      >
        <div className="px-4 py-2.5 flex items-center justify-between">
          <span className="b-h text-sm">Stored objects ({blobs.length})</span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="b-btn b-btn-ghost"
          >
            Refresh
          </button>
        </div>
        {blobs.length === 0 ? (
          <div className="p-4" style={{ color: "var(--b-pitch-500)" }}>
            No blobs archived yet. Upload a file or ingest a meeting/email to
            create a{" "}
            <code style={{ fontFamily: "var(--b-font-mono)" }}>
              brain-blob://
            </code>{" "}
            object.
          </div>
        ) : (
          blobs.map((b) => (
            <div
              key={b.id}
              className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div
                  className="font-medium truncate"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {b.filename}{" "}
                  <span
                    className="font-normal"
                    style={{
                      fontFamily: "var(--b-font-mono)",
                      color: "var(--b-blueprint)",
                    }}
                  >
                    {b.blobUri}
                  </span>
                </div>
                <div style={{ color: "var(--b-pitch-500)" }}>
                  {b.category} · {formatBytes(b.sizeBytes)} · {b.storageBackend}{" "}
                  · retention: {b.retentionPolicy}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    if (!(await openBlob(b.id, controlPlaneUrl))) {
                      toast.error("That file could not be opened");
                    }
                  }}
                  className="b-btn b-btn-secondary"
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteBlob(b.id, controlPlaneUrl);
                    toast.success(`Deleted ${b.blobUri}`);
                    await refresh();
                  }}
                  className="b-btn b-btn-ghost"
                >
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// =============================================================================
// 2. ZERO-CONTEXT AES-256-GCM ENCRYPTED VAULT PANEL
// =============================================================================
export function VaultLivePanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const [secrets, setSecrets] = useState<VaultSecretMetadata[]>([]);
  const [audit, setAudit] = useState<VaultAuditEntry[]>([]);
  const [handle, setHandle] = useState("vault://anthropic-prod");
  const [provider, setProvider] = useState("anthropic");
  const [injectMode, setInjectMode] = useState("header");
  const [headerName, setHeaderName] = useState("x-api-key");
  const [allowedDomains, setAllowedDomains] = useState("api.anthropic.com");
  const [secretValue, setSecretValue] = useState("");
  const [busy, setBusy] = useState(false);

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

  const applyPreset = (p: string) => {
    setProvider(p);
    if (p === "anthropic") {
      setHandle("vault://anthropic-prod");
      setInjectMode("header");
      setHeaderName("x-api-key");
      setAllowedDomains("api.anthropic.com");
    } else if (p === "openai") {
      setHandle("vault://openai-prod");
      setInjectMode("bearer");
      setHeaderName("Authorization");
      setAllowedDomains("api.openai.com");
    } else if (p === "google") {
      setHandle("vault://gemini-prod");
      setInjectMode("query");
      setHeaderName("key");
      setAllowedDomains("generativelanguage.googleapis.com");
    } else if (p === "elevenlabs") {
      setHandle("vault://elevenlabs-prod");
      setInjectMode("header");
      setHeaderName("xi-api-key");
      setAllowedDomains("api.elevenlabs.io");
    } else if (p === "aws_s3") {
      setHandle("vault://s3-secret-key");
      setInjectMode("header");
      setHeaderName("X-S3-Secret");
      setAllowedDomains("amazonaws.com, r2.cloudflarestorage.com");
    } else if (p === "github") {
      setHandle("vault://github-org");
      setInjectMode("bearer");
      setHeaderName("Authorization");
      setAllowedDomains("api.github.com, github.com");
    }
  };

  const handleSave = async () => {
    if (!handle.trim() || !secretValue.trim()) return;
    setBusy(true);
    const res = await saveVaultSecret(
      {
        handle: handle.trim(),
        provider,
        injectMode,
        headerName,
        allowedDomains: allowedDomains
          .split(",")
          .map((d) => d.trim())
          .filter(Boolean),
        secretValue: secretValue.trim(),
      },
      controlPlaneUrl,
    );
    setBusy(false);
    if (res.ok) {
      setSecretValue("");
      toast.success(`Encrypted & stored ${res.secret?.handle} (AES-256-GCM)`);
      await refresh();
    } else {
      toast.error(res.error || "Failed to encrypt secret");
    }
  };

  return (
    <div className="space-y-4">
      <div className="b-card p-5 space-y-3 text-xs">
        <div className="b-h text-sm">
          Encrypt &amp; store real credential (AES-256-GCM)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            ["anthropic", "Claude / Anthropic"],
            ["openai", "OpenAI / Codex"],
            ["google", "Gemini"],
            ["elevenlabs", "ElevenLabs"],
            ["github", "GitHub PAT"],
            ["aws_s3", "S3 / R2"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => applyPreset(id)}
              className={`b-btn ${provider === id ? "b-btn-selected" : "b-btn-secondary"}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="vault://handle-name"
            className="b-input px-2.5 py-1.5 text-xs"
            style={{ fontFamily: "var(--b-font-mono)" }}
          />
          <input
            type="password"
            value={secretValue}
            onChange={(e) => setSecretValue(e.target.value)}
            placeholder="Secret / API key (encrypted at rest, never echoed)"
            className="b-input px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={allowedDomains}
            onChange={(e) => setAllowedDomains(e.target.value)}
            placeholder="Allowlisted domains (comma-separated)"
            className="b-input px-2.5 py-1.5 text-xs"
          />
          <div className="flex gap-2">
            <select
              value={injectMode}
              onChange={(e) => setInjectMode(e.target.value)}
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
              onChange={(e) => setHeaderName(e.target.value)}
              placeholder="Header / param name"
              className="b-input flex-1 px-2 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy || !handle.trim() || !secretValue.trim()}
            onClick={() => void handleSave()}
            className="b-btn b-btn-bolster"
          >
            Encrypt &amp; save to Vault
          </button>
        </div>
      </div>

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
            No encrypted keys stored yet. Add an Anthropic, OpenAI, or Gemini
            key above to enable live cloud agent completions.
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
              <button
                type="button"
                onClick={async () => {
                  await deleteVaultSecret(s.handle, controlPlaneUrl);
                  toast.success(`Removed ${s.handle}`);
                  await refresh();
                }}
                className="b-btn b-btn-ghost"
              >
                Delete
              </button>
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

// =============================================================================
// 3. REAL CRON ROUTINE RUN HISTORY PANEL
// =============================================================================
export function RoutinesLivePanel({ refreshToken }: { refreshToken: number }) {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const [runs, setRuns] = useState<RoutineRunRecord[]>([]);

  const load = useCallback(async () => {
    setRuns(await fetchRoutineRuns(controlPlaneUrl));
  }, [controlPlaneUrl]);

  useEffect(() => {
    if (refreshToken >= 0) {
      void load();
    }
  }, [load, refreshToken]);

  return (
    <div
      className="b-card divide-y text-xs"
      style={{ borderColor: "var(--b-pitch-200)" }}
    >
      <div className="px-4 py-2.5 flex items-center justify-between">
        <span className="b-h text-sm">Execution history ({runs.length})</span>
        <button
          type="button"
          onClick={() => void load()}
          className="b-btn b-btn-ghost"
        >
          Refresh
        </button>
      </div>
      {runs.length === 0 ? (
        <div className="p-4" style={{ color: "var(--b-pitch-500)" }}>
          No runs recorded yet. Click “Run now” on any routine above to execute
          it on the backend, commit to Company brain, and post to its channel.
        </div>
      ) : (
        runs.slice(0, 10).map((run) => (
          <div key={run.id} className="px-4 py-3 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
                {run.routineName} → #{run.channelId}
              </span>
              <span style={{ color: "var(--b-pitch-500)" }}>
                {run.triggerSource} · {run.durationMs}ms
                {run.brainCommit ? ` · git ${run.brainCommit}` : ""}
              </span>
            </div>
            <p style={{ color: "var(--b-pitch-600)" }}>{run.summary}</p>
          </div>
        ))
      )}
    </div>
  );
}

// =============================================================================
// 4. FIRST-CLASS INGESTION & WEBHOOKS PANEL (Meetings, Email, Git)
// =============================================================================
export function IngestionLivePanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const hydrate = useBolsterHqStore((s) => s.hydrate);
  const [events, setEvents] = useState<IngestionEventRecord[]>([]);
  const [meetingTitle, setMeetingTitle] = useState("Q1 Launch Standup");
  const [meetingTranscript, setMeetingTranscript] = useState(
    "Sarah: Checkout v3 is ready for QA.\nACTION: Verify Stripe webhook idempotency before launch\nACTION: Export mobile ad cuts for Meta campaign",
  );
  const [emailFrom, setEmailFrom] = useState("ops@stripe.com");
  const [emailSubject, setEmailSubject] = useState(
    "Action required: Review Q1 billing webhook settings",
  );
  const [emailBody, setEmailBody] = useState(
    "Please review and confirm your production webhook retry policy before Friday.",
  );
  const [gitInfo, setGitInfo] = useState<{
    branch: string;
    commits: Array<{
      hash: string;
      author: string;
      when: string;
      message: string;
    }>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const baseUrl = resolveControlPlaneBaseUrl(controlPlaneUrl);

  const refresh = useCallback(async () => {
    setEvents(await fetchIngestionEvents(controlPlaneUrl));
  }, [controlPlaneUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="space-y-4 text-xs">
      {/* Live Webhook Endpoints */}
      <div className="b-card p-5 space-y-3">
        <div className="b-h text-sm">Live ingestion webhook endpoints</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {[
            [
              "Zoom / Meet / Teams webhook",
              `${baseUrl}/api/v1/webhooks/meetings/zoom`,
            ],
            [
              "Email ingress webhook",
              `${baseUrl}/api/v1/webhooks/email/google`,
            ],
          ].map(([label, url]) => (
            <div
              key={label}
              className="p-2.5 rounded-(--b-radius) flex items-center justify-between gap-2"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-pitch-200)",
              }}
            >
              <div className="min-w-0">
                <div style={{ color: "var(--b-pitch-500)" }}>{label}</div>
                <div
                  className="truncate"
                  style={{
                    fontFamily: "var(--b-font-mono)",
                    color: "var(--b-pitch)",
                  }}
                >
                  {url}
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await copyToClipboard(url);
                  toast.success("Copied webhook URL");
                }}
                className="b-btn b-btn-secondary shrink-0"
              >
                Copy
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Live Pipeline Triggers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Meeting Ingest */}
        <div className="b-card p-5 space-y-3">
          <div className="b-h text-sm">Ingest meeting → S3 + Brain + Tasks</div>
          <input
            type="text"
            value={meetingTitle}
            onChange={(e) => setMeetingTitle(e.target.value)}
            placeholder="Meeting title"
            className="b-input w-full px-2.5 py-1.5 text-xs"
          />
          <textarea
            rows={3}
            value={meetingTranscript}
            onChange={(e) => setMeetingTranscript(e.target.value)}
            className="b-input w-full px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await ingestMeetingApi(
                {
                  provider: "zoom",
                  title: meetingTitle,
                  transcript: meetingTranscript,
                  channelId: "q1-checkout-launch",
                },
                controlPlaneUrl,
              );
              setBusy(false);
              if (res?.ok) {
                toast.success(
                  `Archived ${res.blob?.blobUri} · committed ${res.brainPath} · ${res.tasksCreated?.length ?? 0} task(s) created`,
                );
                await refresh();
                await hydrate();
              } else {
                toast.error("Meeting ingestion failed");
              }
            }}
            className="b-btn b-btn-bolster"
          >
            Run meeting ingest
          </button>
        </div>

        {/* Email Ingress */}
        <div className="b-card p-5 space-y-3">
          <div className="b-h text-sm">
            Ingest email → S3 + Brain + Auto-Task
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={emailFrom}
              onChange={(e) => setEmailFrom(e.target.value)}
              placeholder="From address"
              className="b-input px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              placeholder="Subject"
              className="b-input px-2.5 py-1.5 text-xs"
            />
          </div>
          <textarea
            rows={3}
            value={emailBody}
            onChange={(e) => setEmailBody(e.target.value)}
            className="b-input w-full px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await ingestEmailApi(
                {
                  provider: "google",
                  from: emailFrom,
                  subject: emailSubject,
                  body: emailBody,
                  channelId: "engineering",
                  autoCreateTasks: true,
                },
                controlPlaneUrl,
              );
              setBusy(false);
              if (res?.ok) {
                toast.success(
                  `Archived ${res.blob?.blobUri} · ${res.tasksCreated?.length ?? 0} auto-task(s) added to My day`,
                );
                await refresh();
                await hydrate();
              } else {
                toast.error("Email ingestion failed");
              }
            }}
            className="b-btn b-btn-primary"
          >
            Run email ingress
          </button>
        </div>
      </div>

      {/* Live Git Sync */}
      <div className="b-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="b-h text-sm">Live Git workspace sync</div>
            <div style={{ color: "var(--b-pitch-500)" }}>
              Inspect real branches and commits via backend Git service
              (zero-context Vault PATs supported).
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await syncGitRepoApi(
                { repoId: "berd" },
                controlPlaneUrl,
              );
              setBusy(false);
              if (res?.synced) {
                setGitInfo({ branch: res.branch, commits: res.commits });
                toast.success(
                  `Synced branch ${res.branch} (${res.commits.length} recent commits)`,
                );
              }
            }}
            className="b-btn b-btn-secondary"
          >
            Sync local Git
          </button>
        </div>
        {gitInfo && (
          <div className="space-y-1 pt-1">
            <div
              style={{
                fontFamily: "var(--b-font-mono)",
                color: "var(--b-blueprint)",
              }}
            >
              branch: {gitInfo.branch}
            </div>
            {gitInfo.commits.map((c) => (
              <div key={c.hash} style={{ color: "var(--b-pitch-600)" }}>
                <code style={{ fontFamily: "var(--b-font-mono)" }}>
                  {c.hash}
                </code>{" "}
                {c.message} — {c.author} ({c.when})
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ingestion Audit Feed */}
      {events.length > 0 && (
        <div
          className="b-card divide-y"
          style={{ borderColor: "var(--b-pitch-200)" }}
        >
          <div className="px-4 py-2.5 b-h text-sm">
            Recent ingestion events ({events.length})
          </div>
          {events.slice(0, 8).map((ev) => (
            <div
              key={ev.id}
              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <span
                  className="font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  [{ev.kind}/{ev.provider}] {ev.title}
                </span>
                <div style={{ color: "var(--b-pitch-500)" }}>
                  {ev.blobUri} · {ev.brainPath} · {ev.tasksCreated} task(s)
                </div>
              </div>
              <span style={{ color: "var(--b-pitch-500)" }}>
                {new Date(ev.createdAt).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// 5. LIVE AI GATEWAY USAGE PANEL
// =============================================================================
export function AiUsageLivePanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const [usage, setUsage] = useState<AiUsageSummary | null>(null);

  useEffect(() => {
    void fetchAiUsage(controlPlaneUrl).then(setUsage);
  }, [controlPlaneUrl]);

  return (
    <div className="b-card p-5 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div>
        <div className="b-h text-sm">Live multi-model gateway telemetry</div>
        <div style={{ color: "var(--b-pitch-500)" }}>
          {usage
            ? `${usage.calls} live API call(s) · ${(usage.inputTokens + usage.outputTokens).toLocaleString()} tokens · $${usage.totalUsd.toFixed(4)} tracked spend${usage.unpricedCalls ? `, plus ${usage.unpricedCalls} call(s) without a known price` : ""}`
            : "Loading gateway telemetry…"}
        </div>
      </div>
      <button
        type="button"
        onClick={() => openSettings("vault")}
        className="b-btn b-btn-secondary"
      >
        Manage API keys in Vault
      </button>
    </div>
  );
}
