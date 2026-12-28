import { useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { Muted } from "../products/parts";
import { isListed, useProducts } from "../products/useProducts";
import { Btn, Choose, Input, Textarea } from "../ui";
import { requestsApi } from "./api";
import type {
  HqRequest,
  PreflightResult,
  RequestKind,
  RequestSeverity,
} from "./types";

const SEVERITY_OPTIONS = [
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];

/** AI Bug Reader & Feature Submission Modal.
    Reads notes before submit to prompt for better context (video, LogRocket, steps),
    checks for duplicate open requests, and promotes `+1 & add my context` in the footer
    when a duplicate matches. */
export function SubmitRequestDialog({
  defaultProductId,
  defaultKind = "bug",
  onClose,
  onCreated,
}: {
  defaultProductId?: string;
  defaultKind?: Exclude<RequestKind, "build">;
  onClose: () => void;
  onCreated?: (req: HqRequest) => void;
}) {
  const allProducts = useProducts((s) => s.home?.products) ?? [];
  const products = allProducts.filter(
    (p) => isListed(p) || p.id === defaultProductId,
  );
  const [kind, setKind] = useState<Exclude<RequestKind, "build">>(defaultKind);
  const [productId, setProductId] = useState(
    defaultProductId ?? products[0]?.id ?? "",
  );
  const [severity, setSeverity] = useState<RequestSeverity>("normal");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [videoName, setVideoName] = useState("");
  const [logRocketUrl, setLogRocketUrl] = useState("");
  const [customerInput, setCustomerInput] = useState("");
  const [customers, setCustomers] = useState<string[]>([]);
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [error, setError] = useState("");

  const productOptions = products.map((p) => ({ value: p.id, label: p.name }));
  const selectedProduct = products.find((p) => p.id === productId);

  useEffect(() => {
    const trimmed = notes.trim();
    if (!trimmed && !title.trim()) {
      setPreflight(null);
      return;
    }
    const timer = setTimeout(() => {
      void requestsApi
        .preflight({
          title: title.trim(),
          notes: trimmed,
          hasVideo: Boolean(videoName.trim()),
          hasLogRocket: Boolean(logRocketUrl.trim()),
        })
        .then(setPreflight)
        .catch(() => {});
    }, 260);
    return () => clearTimeout(timer);
  }, [title, notes, videoName, logRocketUrl]);

  const addCustomer = () => {
    const entries = customerInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!entries.length) return;
    setCustomers((prev) => Array.from(new Set([...prev, ...entries])));
    setCustomerInput("");
  };

  const removeCustomer = (c: string) =>
    setCustomers((prev) => prev.filter((item) => item !== c));

  const videos = videoName.trim()
    ? [{ name: videoName.trim(), duration: "Attached" }]
    : [];
  const logRocket = logRocketUrl.trim()
    ? [
        {
          id: logRocketUrl.trim().split("/").pop() || "session",
          url: logRocketUrl.trim(),
          matchedBy: "Attached on submit",
        },
      ]
    : [];

  const topDuplicate = preflight?.duplicates[0] ?? null;
  const canSubmit = Boolean(notes.trim() || title.trim());

  const createNew = async () => {
    setError("");
    try {
      const created = await requestsApi.create({
        kind,
        productId: productId || "general",
        productName: selectedProduct?.name ?? "Bolster HQ",
        title: title.trim() || undefined,
        notes: notes.trim() || title.trim(),
        severity,
        customers,
        videos,
        logRocket,
      });
      onCreated?.(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit request");
    }
  };

  const mergeIntoDuplicate = async (dup: HqRequest) => {
    setError("");
    try {
      const updated = await requestsApi.upvote(dup.id, {
        notes: notes.trim() || title.trim(),
        customers,
        videos,
        logRocket,
        severity,
      });
      onCreated?.(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not merge +1");
    }
  };

  const clarity = preflight?.clarityScore ?? 0;
  const clarityColor =
    clarity >= 85
      ? "var(--b-focus)"
      : clarity >= 60
        ? "var(--b-pitch)"
        : "var(--b-warn-ink)";

  return (
    <HqDialog
      title="Report bug or feature request"
      onClose={onClose}
      wide
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          {topDuplicate ? (
            <>
              <Btn
                severity="tertiary-borderless"
                disabled={!canSubmit}
                action={createNew}
              >
                Create new anyway
              </Btn>
              <Btn
                severity="bolster"
                disabled={!canSubmit}
                action={() => mergeIntoDuplicate(topDuplicate)}
              >
                <FaIcon name="plus" className="w-3 h-3" />
                +1 &amp; add my context
              </Btn>
            </>
          ) : (
            <Btn severity="bolster" disabled={!canSubmit} action={createNew}>
              Submit {kind === "bug" ? "bug" : "feature"}
            </Btn>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {/* Kind switcher + Product + Severity */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <span
              className="block text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Type
            </span>
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-(--b-radius)"
              style={{
                background: "var(--b-page)",
                border: "1px solid var(--b-line-input)",
              }}
            >
              {(["bug", "feature"] as const).map((k) => {
                const active = kind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setKind(k)}
                    className="h-7 rounded-(--b-radius-control) text-xs font-medium transition flex items-center justify-center gap-1.5"
                    style={
                      active
                        ? {
                            background: "var(--b-bolster)",
                            color: "var(--b-bolster-ink)",
                            boxShadow: "var(--b-shadow-sm)",
                          }
                        : { color: "var(--b-pitch)" }
                    }
                  >
                    <FaIcon
                      name={k === "bug" ? "bug" : "star"}
                      className="w-3 h-3"
                    />
                    {k === "bug" ? "Bug" : "Feature"}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <span
              className="block text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Product
            </span>
            <Choose
              value={productId}
              options={
                productOptions.length > 0
                  ? productOptions
                  : [{ value: "general", label: "Bolster HQ" }]
              }
              onChange={(v) => setProductId(v ?? "")}
            />
          </div>

          <div className="space-y-1">
            <span
              className="block text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Severity
            </span>
            <Choose
              value={severity}
              options={SEVERITY_OPTIONS}
              onChange={(v) => setSeverity(v as RequestSeverity)}
            />
          </div>
        </div>

        {/* Title & Notes */}
        <div className="space-y-2.5">
          <Input
            label="Short title (optional)"
            placeholder={
              kind === "bug"
                ? "e.g. Split view focus jumps when switching tabs"
                : "e.g. Allow inviting external reviewers via magic link"
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Textarea
            label="What happened and what did you expect?"
            rows={4}
            placeholder="Describe the steps you took, what went wrong, and what should happen instead..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {/* Live AI Bug Reader clarity feedback */}
        {preflight && (
          <div
            className="rounded-(--b-radius) px-3.5 py-2.5 space-y-1.5"
            style={{
              background: "var(--b-cement-100)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span
                className="font-medium flex items-center gap-1.5"
                style={{ color: "var(--b-pitch)" }}
              >
                <FaIcon name="sparkles" className="w-3 h-3" />
                AI Bug Reader clarity
              </span>
              <span
                className="tabular-nums font-medium"
                style={{ color: clarityColor }}
              >
                {clarity}%
              </span>
            </div>
            <div
              className="h-1.5 rounded-full overflow-hidden"
              style={{ background: "var(--b-line-card)" }}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, clarity)}%`,
                  background: clarityColor,
                }}
              />
            </div>
            {preflight.missing.length > 0 ? (
              <ul
                className="text-xs space-y-0.5 pt-0.5"
                style={{ color: "var(--b-pitch-600)" }}
              >
                {preflight.missing.map((m) => (
                  <li key={m} className="flex items-center gap-1.5">
                    <FaIcon name="info" className="w-3 h-3 shrink-0" />
                    <span>{m}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
                Looks clear — enough context for triage and code lookup.
              </p>
            )}
          </div>
        )}

        {/* Duplicate detection banner */}
        {topDuplicate && (
          <div
            className="rounded-(--b-radius) px-3.5 py-3 space-y-1.5"
            style={{
              background: "var(--b-warn-bg)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-medium flex items-center gap-1.5"
                style={{ color: "var(--b-warn-ink)" }}
              >
                <FaIcon name="warning" className="w-3.5 h-3.5" />
                Possible duplicate found
              </span>
              <span
                className="text-xs tabular-nums font-medium"
                style={{ color: "var(--b-warn-ink)" }}
              >
                +1 ({topDuplicate.votes})
              </span>
            </div>
            <p
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              {topDuplicate.title}
            </p>
            <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
              Use “+1 &amp; add my context” below to attach your notes, video,
              LogRocket link, and customer emails to this existing request and
              notify its channel.
            </p>
          </div>
        )}

        {/* Video & LogRocket attachments */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Screen recording / video link (optional)"
            placeholder="Paste Loom/video URL or filename"
            value={videoName}
            onChange={(e) => setVideoName(e.target.value)}
          />
          <Input
            label="LogRocket session URL (optional)"
            placeholder="https://app.logrocket.com/..."
            value={logRocketUrl}
            onChange={(e) => setLogRocketUrl(e.target.value)}
          />
        </div>

        {/* Notify customers */}
        <div className="space-y-1.5">
          <span
            className="block text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Notify customers (optional)
          </span>
          <Muted className="block">
            Auto-emailed on: Build started · In testing · Deployed / live
          </Muted>
          <div className="flex gap-2">
            <div className="flex-1">
              <Input
                placeholder="customer@company.com (press Enter to add)"
                value={customerInput}
                onChange={(e) => setCustomerInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomer();
                  }
                }}
              />
            </div>
            <Btn severity="secondary" onClick={addCustomer}>
              Add
            </Btn>
          </div>
          {customers.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {customers.map((c) => (
                <span
                  key={c}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs"
                  style={{
                    background: "var(--b-cement-100)",
                    border: "1px solid var(--b-line-input)",
                    color: "var(--b-pitch)",
                  }}
                >
                  <span>{c}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${c}`}
                    onClick={() => removeCustomer(c)}
                    className="opacity-70 hover:opacity-100"
                  >
                    <FaIcon name="x" className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="text-xs"
            style={{ color: "var(--b-danger-ink)" }}
          >
            {error}
          </p>
        )}
      </div>
    </HqDialog>
  );
}
