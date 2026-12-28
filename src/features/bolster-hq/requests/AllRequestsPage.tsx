import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { day, Empty, Muted, Pill } from "../products/parts";
import {
  isListed,
  openAllRequests,
  openProduct,
  useProducts,
} from "../products/useProducts";
import { useLocalChangesSummary } from "../store/localChangesSummary";
import { Btn, Checkbox } from "../ui";
import { requestsApi } from "./api";
import { SubmitRequestDialog } from "./SubmitRequestDialog";
import type { HqRequest, RequestKind, RequestSeverity } from "./types";

type StatusBucket = "open" | "done";
type Density = "comfy" | "compact";

interface UnifiedRow {
  id: string;
  kind: RequestKind;
  title: string;
  productId: string;
  productName: string;
  severity: RequestSeverity;
  statusBucket: StatusBucket;
  statusLabel: string;
  statusTone: "plain" | "warn" | "info" | "bad";
  votes: number;
  understandingPct: number | null;
  fixConfidencePct: number | null;
  meta: string;
  updatedAt: string;
  isOpenChat?: boolean;
  codingId?: string;
  request?: HqRequest;
}

const SEVERITY_TONE: Record<RequestSeverity, "bad" | "warn" | "plain"> = {
  critical: "bad",
  high: "warn",
  normal: "plain",
  low: "plain",
};

const SEVERITY_LABEL: Record<RequestSeverity, string> = {
  critical: "Critical",
  high: "High",
  normal: "Normal",
  low: "Low",
};

function requestStatusDisplay(req: HqRequest): {
  label: string;
  tone: "plain" | "warn" | "info" | "bad";
} {
  if (req.status === "deployed") {
    const qcTotal = req.qcChecks.length;
    const qcPassed = req.qcChecks.filter(
      (q) => q.status === "succeeded" || q.status === "corrected",
    ).length;
    return {
      label:
        qcTotal > 0
          ? `Shipped · QC ${qcPassed}/${qcTotal}`
          : req.deployedTo
            ? `Deployed · ${req.deployedTo}`
            : "Shipped",
      tone: "plain",
    };
  }
  if (req.status === "needs_context" || req.combinedPct < 60) {
    return { label: "Needs context", tone: "warn" };
  }
  if (req.status === "qc") {
    return { label: "Ready for QC", tone: "info" };
  }
  if (req.status === "in_progress") {
    return { label: "In progress", tone: "plain" };
  }
  if (req.combinedPct > 90) {
    return { label: "Auto-fix ready", tone: "info" };
  }
  return { label: "Ready to build", tone: "plain" };
}

/** App-wide "All requests & builds" page in Bolster Release 1010 table/list format.
    Defaults to Open (including active open Build chats). Clicking an open Build/chat jumps
    straight to the Build chat; clicking a Bug, Feature, or deployed Build opens its detail
    and permanent QC record. */
export function AllRequestsPage() {
  const allProducts = useProducts((s) => s.home?.products) ?? [];
  const products = useMemo(
    () => allProducts.filter((p) => isListed(p)),
    [allProducts],
  );
  const localItems = useLocalChangesSummary((s) => s.items);
  const [requests, setRequests] = useState<HqRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [bucket, setBucket] = useState<StatusBucket>("open");
  const [kindFilter, setKindFilter] = useState<RequestKind | "all">("all");
  const [productFilter, setProductFilter] = useState<string>("all");
  const [severityFilter, setSeverityFilter] = useState<RequestSeverity | "all">(
    "all",
  );
  const [search, setSearch] = useState("");
  const [density, setDensity] = useState<Density>("comfy");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await requestsApi.list();
      setRequests(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setFiltersOpen(false);
        setSettingsOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const productNameById = useMemo(
    () => new Map(products.map((p) => [p.id, p.name])),
    [products],
  );

  // Combine persisted requests with live open Build chats so open chats appear under Open.
  const allRows: UnifiedRow[] = useMemo(() => {
    const reqRows: UnifiedRow[] = requests.map((req) => {
      const st = requestStatusDisplay(req);
      const metaParts = [
        req.posterName,
        ...(req.videos.length > 0 ? ["Video"] : []),
        ...(req.logRocket.length > 0 ? ["LogRocket"] : []),
        ...(req.customers.length > 0
          ? [`${req.customers.length} notified`]
          : []),
      ].filter(Boolean);
      return {
        id: req.id,
        kind: req.kind,
        title: req.title,
        productId: req.productId,
        productName:
          req.productName || productNameById.get(req.productId) || "Bolster HQ",
        severity: req.severity,
        statusBucket: req.status === "deployed" ? "done" : "open",
        statusLabel: st.label,
        statusTone: st.tone,
        votes: req.votes,
        understandingPct: req.understandingPct,
        fixConfidencePct: req.fixConfidencePct,
        meta: metaParts.join(" · "),
        updatedAt: req.updatedAt,
        isOpenChat:
          req.kind === "build" &&
          req.status !== "deployed" &&
          Boolean(req.changeId),
        codingId: req.changeId ?? undefined,
        request: req,
      };
    });

    const existingChangeIds = new Set(
      requests.map((r) => r.changeId).filter(Boolean),
    );
    const chatRows: UnifiedRow[] = localItems
      .filter((item) => !existingChangeIds.has(item.changeId))
      .map((item) => ({
        id: `chat-${item.changeId}`,
        kind: "build",
        title: item.title,
        productId: item.productId,
        productName: productNameById.get(item.productId) ?? "Bolster HQ",
        severity: "normal",
        statusBucket: "open",
        statusLabel: item.status || "Open chat",
        statusTone: "plain",
        votes: 1,
        understandingPct: null,
        fixConfidencePct: null,
        meta: `Open chat${item.deployedBranch ? ` · ${item.deployedBranch}` : ""}`,
        updatedAt: new Date().toISOString(),
        isOpenChat: true,
        codingId: item.changeId,
      }));

    return [...chatRows, ...reqRows];
  }, [requests, localItems, productNameById]);

  const openCount = allRows.filter((r) => r.statusBucket === "open").length;
  const doneCount = allRows.filter((r) => r.statusBucket === "done").length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (row.statusBucket !== bucket) return false;
      if (kindFilter !== "all" && row.kind !== kindFilter) return false;
      if (productFilter !== "all" && row.productId !== productFilter)
        return false;
      if (severityFilter !== "all" && row.severity !== severityFilter)
        return false;
      if (q) {
        const hay = `${row.title} ${row.productName} ${row.meta}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, bucket, kindFilter, productFilter, severityFilter, search]);

  const activeFilterCount =
    (productFilter !== "all" ? 1 : 0) + (severityFilter !== "all" ? 1 : 0);

  const toggleAll = (checked: boolean) => {
    if (checked) setSelected(new Set(filtered.map((r) => r.id)));
    else setSelected(new Set());
  };

  const toggleOne = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleRowOpen = (row: UnifiedRow) => {
    if (row.isOpenChat && row.codingId) {
      openProduct(row.productId, { tab: "code", codingId: row.codingId });
      return;
    }
    if (row.request) {
      openAllRequests(row.request.id);
    }
  };

  const handleUpvote = async (e: React.MouseEvent, req: HqRequest) => {
    e.stopPropagation();
    // Optimistic +1 update
    setRequests((prev) =>
      prev.map((r) => (r.id === req.id ? { ...r, votes: r.votes + 1 } : r)),
    );
    try {
      const updated = await requestsApi.upvote(req.id);
      setRequests((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r)),
      );
    } catch {
      setRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, votes: req.votes } : r)),
      );
    }
  };

  const allSelected =
    filtered.length > 0 && filtered.every((r) => selected.has(r.id));

  return (
    <div
      className="h-full flex flex-col"
      style={{ background: "var(--b-page)" }}
    >
      {/* Page header */}
      <header
        className="px-4 sm:px-7 py-4 shrink-0 flex flex-wrap items-center justify-between gap-3"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="min-w-0">
          <h1 className="b-h text-lg sm:text-xl">All requests &amp; builds</h1>
          <Muted className="block mt-0.5">
            Every bug, feature request, open chat, and deploy record across all
            products.
          </Muted>
        </div>
        <Btn severity="bolster" onClick={() => setSubmitting(true)}>
          <FaIcon name="plus" className="w-3 h-3" />
          Report bug / feature
        </Btn>
      </header>

      {/* Main list card */}
      <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 sm:px-7 sm:py-5">
        <div
          className="rounded-(--b-radius-card) overflow-hidden"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
            boxShadow: "var(--b-shadow-sm)",
          }}
        >
          {/* Release 1010 h-12 top toolbar */}
          <div
            ref={popoverRef}
            className="min-h-12 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 relative"
            style={{ borderBottom: "1px solid var(--b-line-card)" }}
          >
            <div className="flex flex-wrap items-center gap-2">
              {/* Prominent Open | Done segmented switcher */}
              <div
                className="inline-flex items-center p-0.5 rounded-(--b-radius)"
                style={{
                  background: "var(--b-cement-100)",
                  border: "1px solid var(--b-line-card)",
                }}
              >
                {(
                  [
                    { id: "open", label: `Open (${openCount})` },
                    { id: "done", label: `Done (${doneCount})` },
                  ] as const
                ).map((tab) => {
                  const active = bucket === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setBucket(tab.id);
                        setSelected(new Set());
                      }}
                      className="h-7 px-3 rounded-(--b-radius-control) text-xs font-medium tabular-nums transition"
                      style={
                        active
                          ? {
                              background: "var(--b-bolster)",
                              color: "var(--b-bolster-ink)",
                            }
                          : { color: "var(--b-pitch-600)" }
                      }
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <span
                className="hidden sm:block h-5 w-px"
                style={{ background: "var(--b-line-card)" }}
              />

              {/* Kind pills */}
              <div className="inline-flex items-center gap-1">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "bug", label: "Bug" },
                    { id: "feature", label: "Feature" },
                    { id: "build", label: "Build" },
                  ] as const
                ).map((k) => {
                  const active = kindFilter === k.id;
                  return (
                    <button
                      key={k.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setKindFilter(k.id)}
                      className="h-7 px-2.5 rounded-(--b-radius-control) text-xs font-medium transition"
                      style={
                        active
                          ? {
                              background: "var(--b-selected-bg)",
                              border: "1px solid var(--b-line-input)",
                              color: "var(--b-pitch)",
                            }
                          : {
                              border: "1px solid transparent",
                              color: "var(--b-pitch-600)",
                            }
                      }
                    >
                      {k.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Clean right controls: Search + Filters popover + View settings */}
            <div className="flex items-center gap-1.5">
              <div className="relative">
                <FaIcon
                  name="search"
                  className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: "var(--b-pitch-500)" }}
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search..."
                  aria-label="Search requests"
                  className="h-8 pl-7 pr-2.5 w-40 sm:w-52 rounded-(--b-radius) text-xs outline-none"
                  style={{
                    background: "var(--b-cement-100)",
                    border: "1px solid var(--b-line-card)",
                    color: "var(--b-pitch)",
                  }}
                />
              </div>

              {/* Filters button */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setFiltersOpen((v) => !v);
                    setSettingsOpen(false);
                  }}
                  className="h-8 px-2.5 rounded-(--b-radius) text-xs font-medium inline-flex items-center gap-1.5 transition"
                  style={{
                    background:
                      activeFilterCount > 0 || filtersOpen
                        ? "var(--b-selected-bg)"
                        : "var(--b-cement-100)",
                    border: "1px solid var(--b-line-card)",
                    color: "var(--b-pitch)",
                  }}
                >
                  <FaIcon name="filter" className="w-3 h-3" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span
                      className="px-1.5 py-0.5 rounded-full text-[10px] tabular-nums"
                      style={{
                        background: "var(--b-focus)",
                        color: "#fff",
                      }}
                    >
                      {activeFilterCount}
                    </span>
                  )}
                </button>
                {filtersOpen && (
                  <div
                    className="absolute right-0 mt-1.5 w-64 rounded-(--b-radius-card) p-3 space-y-3 z-20"
                    style={{
                      background: "var(--b-white)",
                      border: "1px solid var(--b-line-card)",
                      boxShadow: "var(--b-shadow-md, var(--b-shadow-sm))",
                    }}
                  >
                    <div className="space-y-1">
                      <span
                        className="block text-xs font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        Product
                      </span>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setProductFilter("all")}
                          className="px-2 py-1 rounded text-xs"
                          style={
                            productFilter === "all"
                              ? {
                                  background: "var(--b-selected-bg)",
                                  color: "var(--b-pitch)",
                                }
                              : { color: "var(--b-pitch-600)" }
                          }
                        >
                          All products
                        </button>
                        {products.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setProductFilter(p.id)}
                            className="px-2 py-1 rounded text-xs"
                            style={
                              productFilter === p.id
                                ? {
                                    background: "var(--b-selected-bg)",
                                    color: "var(--b-pitch)",
                                  }
                                : { color: "var(--b-pitch-600)" }
                            }
                          >
                            {p.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span
                        className="block text-xs font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        Severity
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {(
                          ["all", "critical", "high", "normal", "low"] as const
                        ).map((sev) => (
                          <button
                            key={sev}
                            type="button"
                            onClick={() => setSeverityFilter(sev)}
                            className="px-2 py-1 rounded text-xs capitalize"
                            style={
                              severityFilter === sev
                                ? {
                                    background: "var(--b-selected-bg)",
                                    color: "var(--b-pitch)",
                                  }
                                : { color: "var(--b-pitch-600)" }
                            }
                          >
                            {sev === "all" ? "Any" : sev}
                          </button>
                        ))}
                      </div>
                    </div>

                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setProductFilter("all");
                          setSeverityFilter("all");
                        }}
                        className="text-xs underline"
                        style={{ color: "var(--b-pitch-600)" }}
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* View settings (density) */}
              <div className="relative">
                <button
                  type="button"
                  aria-label="View settings"
                  title="View settings"
                  onClick={() => {
                    setSettingsOpen((v) => !v);
                    setFiltersOpen(false);
                  }}
                  className="w-8 h-8 rounded-(--b-radius) grid place-items-center transition"
                  style={{
                    background: settingsOpen
                      ? "var(--b-selected-bg)"
                      : "var(--b-cement-100)",
                    border: "1px solid var(--b-line-card)",
                    color: "var(--b-pitch)",
                  }}
                >
                  <FaIcon name="sliders" className="w-3.5 h-3.5" />
                </button>
                {settingsOpen && (
                  <div
                    className="absolute right-0 mt-1.5 w-44 rounded-(--b-radius-card) p-2.5 space-y-1.5 z-20"
                    style={{
                      background: "var(--b-white)",
                      border: "1px solid var(--b-line-card)",
                      boxShadow: "var(--b-shadow-md, var(--b-shadow-sm))",
                    }}
                  >
                    <span
                      className="block text-xs font-medium px-1"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      Row density
                    </span>
                    {(["comfy", "compact"] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setDensity(d);
                          setSettingsOpen(false);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded text-xs flex items-center justify-between capitalize"
                        style={
                          density === d
                            ? {
                                background: "var(--b-selected-bg)",
                                color: "var(--b-pitch)",
                                fontWeight: 500,
                              }
                            : { color: "var(--b-pitch-600)" }
                        }
                      >
                        <span>{d}</span>
                        {density === d && (
                          <FaIcon name="check" className="w-3 h-3" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Sticky sunken column header */}
          <div
            className="hidden md:grid grid-cols-[28px_minmax(260px,1.8fr)_76px_72px_120px_88px_82px_82px_132px] gap-2 px-4 py-2 text-[11px] font-medium"
            style={{
              background: "var(--b-cement-100)",
              borderBottom: "1px solid var(--b-line-card)",
              color: "var(--b-pitch-600)",
            }}
          >
            <div className="flex items-center">
              <Checkbox
                checked={allSelected}
                onChange={toggleAll}
                aria-label="Select all requests"
              />
            </div>
            <div>Request</div>
            <div>Type</div>
            <div>+1</div>
            <div>Product</div>
            <div>Severity</div>
            <div className="text-right">Understood</div>
            <div className="text-right">Fix conf.</div>
            <div className="text-right">Status</div>
          </div>

          {/* Rows */}
          {loading ? (
            <div
              className="p-6 text-sm"
              style={{ color: "var(--b-pitch-600)" }}
            >
              Loading requests…
            </div>
          ) : error ? (
            <div
              className="p-6 text-sm"
              style={{ color: "var(--b-danger-ink)" }}
            >
              {error}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <Empty>
                {bucket === "open"
                  ? "No open requests or active build chats match your filters."
                  : "No completed requests or deployed builds yet."}
              </Empty>
            </div>
          ) : (
            <div className="divide-y divide-(--b-line-card)">
              {filtered.map((row) => {
                const isChecked = selected.has(row.id);
                const padY = density === "compact" ? "py-2" : "py-3";
                return (
                  <div
                    key={row.id}
                    className={`grid grid-cols-1 md:grid-cols-[28px_minmax(260px,1.8fr)_76px_72px_120px_88px_82px_82px_132px] gap-2 items-center px-4 ${padY} text-left transition hover:bg-(--b-cement-100)`}
                  >
                    <div className="hidden md:flex items-center">
                      <Checkbox
                        checked={isChecked}
                        onChange={(c) => toggleOne(row.id, c)}
                        aria-label={`Select ${row.title}`}
                      />
                    </div>

                    {/* Icon tile + Title + Meta */}
                    <button
                      type="button"
                      onClick={() => handleRowOpen(row)}
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <KindIconTile kind={row.kind} />
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-sm font-medium truncate hover:underline"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {row.title}
                        </div>
                        {density === "comfy" && (
                          <div
                            className="text-xs truncate"
                            style={{ color: "var(--b-pitch-600)" }}
                          >
                            {row.meta || day(row.updatedAt)}
                          </div>
                        )}
                      </div>
                    </button>

                    {/* Kind pill */}
                    <div className="hidden md:block">
                      <Pill
                        tone={
                          row.kind === "bug"
                            ? "bad"
                            : row.kind === "feature"
                              ? "info"
                              : "plain"
                        }
                      >
                        {row.kind === "bug"
                          ? "Bug"
                          : row.kind === "feature"
                            ? "Feature"
                            : "Build"}
                      </Pill>
                    </div>

                    {/* +1 pill */}
                    <div className="hidden md:block">
                      {row.request ? (
                        <button
                          type="button"
                          onClick={(e) =>
                            row.request && void handleUpvote(e, row.request)
                          }
                          className="px-2 py-0.5 rounded-full text-xs tabular-nums font-medium transition hover:opacity-80"
                          style={{
                            border: "1px solid var(--b-line-input)",
                            color: "var(--b-pitch)",
                            background: "var(--b-white)",
                          }}
                        >
                          +1 {row.votes}
                        </button>
                      ) : (
                        <span
                          className="text-xs tabular-nums"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          —
                        </span>
                      )}
                    </div>

                    {/* Product */}
                    <div
                      className="hidden md:block text-xs truncate"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {row.productName}
                    </div>

                    {/* Severity */}
                    <div className="hidden md:block">
                      <Pill tone={SEVERITY_TONE[row.severity]}>
                        {SEVERITY_LABEL[row.severity]}
                      </Pill>
                    </div>

                    {/* Understood % */}
                    <div
                      className="hidden md:block text-right text-xs tabular-nums font-medium"
                      style={{
                        color:
                          row.understandingPct === null
                            ? "var(--b-pitch-500)"
                            : row.understandingPct < 60
                              ? "var(--b-warn-ink)"
                              : "var(--b-pitch)",
                      }}
                    >
                      {row.understandingPct !== null
                        ? `${row.understandingPct}%`
                        : "—"}
                    </div>

                    {/* Fix confidence % */}
                    <div
                      className="hidden md:block text-right text-xs tabular-nums"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {row.fixConfidencePct !== null
                        ? `${row.fixConfidencePct}%`
                        : "—"}
                    </div>

                    {/* Status */}
                    <div className="hidden md:flex justify-end">
                      <span
                        className="text-xs truncate"
                        style={{
                          color:
                            row.statusTone === "warn"
                              ? "var(--b-warn-ink)"
                              : row.statusTone === "info"
                                ? "var(--b-focus)"
                                : "var(--b-pitch-600)",
                          fontWeight:
                            row.statusTone === "warn" ||
                            row.statusTone === "info"
                              ? 500
                              : 400,
                        }}
                      >
                        {row.statusLabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Floating bottom capsule selection bar (Release 1010) */}
      {selected.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30">
          <div
            className="flex items-center gap-3 px-4 py-2 rounded-full text-xs"
            style={{
              background: "var(--b-pitch)",
              color: "var(--b-white)",
              boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
            }}
          >
            <span className="font-medium tabular-nums">
              {selected.size} selected
            </span>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="opacity-80 hover:opacity-100 underline"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {submitting && (
        <SubmitRequestDialog
          onClose={() => setSubmitting(false)}
          onCreated={(created) => {
            setRequests((prev) => [
              created,
              ...prev.filter((r) => r.id !== created.id),
            ]);
            openAllRequests(created.id);
          }}
        />
      )}
    </div>
  );
}

function KindIconTile({ kind }: { kind: RequestKind }) {
  const spec =
    kind === "bug"
      ? {
          icon: "bug" as const,
          bg: "rgba(239, 68, 68, 0.14)",
          color: "var(--b-danger-ink)",
        }
      : kind === "feature"
        ? {
            icon: "star" as const,
            bg: "var(--b-cement-100)",
            color: "var(--b-pitch)",
          }
        : {
            icon: "layers" as const,
            bg: "var(--b-selected-bg)",
            color: "var(--b-focus)",
          };
  return (
    <span
      aria-hidden
      className="w-7 h-7 rounded-(--b-radius) grid place-items-center shrink-0"
      style={{ background: spec.bg, color: spec.color }}
    >
      <FaIcon name={spec.icon} className="w-3.5 h-3.5" />
    </span>
  );
}
