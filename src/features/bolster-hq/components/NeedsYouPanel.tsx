import { useMemo, useState } from "react";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import {
  type NeedsYouRecord,
  useGovernanceStore,
} from "../store/useGovernanceStore";
import { Badge, Btn, Checkbox } from "../ui";
import { FaIcon } from "./FaIcon";

type FilterKind = "all" | "product" | "external" | "financial";

function relativeAge(iso: string): string {
  const diffMin = Math.max(
    1,
    Math.round((Date.now() - new Date(iso).getTime()) / 60_000),
  );
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.round(diffMin / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
}

/**
 * Unified Release 1010 Needs you / Working now / Handled cockpit for My day.
 *
 * Reads from `useGovernanceStore` (fed by Org Chart escalation bubble-up) and scopes
 * automatically to `activePersonId` — reusing MyDayView's person/agent switcher so
 * every human sees only the decisions that bubbled up to them.
 */
export function NeedsYouPanel({ activePersonId }: { activePersonId: string }) {
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const switchView = useBolsterHqStore((s) => s.switchView);

  const pending = useGovernanceStore((s) => s.pending);
  const handled = useGovernanceStore((s) => s.handled);
  const decideEscalation = useGovernanceStore((s) => s.decideEscalation);

  const [filter, setFilter] = useState<FilterKind>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [handledOpen, setHandledOpen] = useState(false);

  const isPerson = people.some((p) => p.id === activePersonId);

  const scopedPending = useMemo(() => {
    if (isPerson) {
      return pending.filter(
        (item) => !item.ownerId || item.ownerId === activePersonId,
      );
    }
    const cleanHandle = activePersonId.replace(/^@/, "");
    return pending.filter((item) => item.originAgentId === cleanHandle);
  }, [pending, activePersonId, isPerson]);

  const filtered = useMemo(() => {
    if (filter === "all") return scopedPending;
    return scopedPending.filter((item) => item.category === filter);
  }, [scopedPending, filter]);

  const workingAgents = useMemo(
    () => agents.filter((a) => a.status === "working").slice(0, 4),
    [agents],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected =
    filtered.length > 0 && filtered.every((i) => selectedIds.has(i.id));
  const someSelected = filtered.some((i) => selectedIds.has(i.id));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((i) => i.id)));
    }
  };

  const approveSelectedEligible = async () => {
    const eligible = filtered.filter(
      (i) => selectedIds.has(i.id) && !i.financial,
    );
    for (const item of eligible) {
      await decideEscalation(item.id, "approve", false);
    }
    setSelectedIds(new Set());
  };

  return (
    <section className="space-y-3" aria-label="Needs you and active work">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div
          className="flex flex-wrap items-center gap-3 tabular-nums"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: "var(--b-blueprint)" }}
            />
            {scopedPending.length} need you
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: "var(--b-orange)" }}
            />
            {workingAgents.length} working now
          </span>
          <span>·</span>
          <span>{handled.length} handled today</span>
        </div>
        <button
          type="button"
          onClick={() => switchView("canvas")}
          className="text-xs font-medium hover:underline"
          style={{ color: "var(--b-blueprint)" }}
        >
          Edit Org Chart routing
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Release 1010 Needs You List Card */}
        <div className="lg:col-span-8 b-card overflow-hidden relative">
          <div
            className="h-12 px-3 flex items-center justify-between gap-2"
            style={{ borderBottom: "1px solid var(--b-line-card)" }}
          >
            <div
              className="inline-flex items-center p-0.5 rounded-(--b-radius) gap-0.5 overflow-x-auto"
              style={{ background: "var(--b-cement-200)" }}
            >
              {(
                [
                  ["all", `Needs you (${scopedPending.length})`],
                  ["product", "Products"],
                  ["external", "External"],
                  ["financial", "Payments"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className="px-2.5 py-1 rounded-(--b-radius-control) text-xs font-medium whitespace-nowrap transition"
                  style={
                    filter === id
                      ? {
                          background: "var(--b-white)",
                          color: "var(--b-pitch)",
                          boxShadow: "var(--b-shadow-xs)",
                        }
                      : { color: "var(--b-pitch-600)" }
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            <span
              className="text-xs hidden sm:inline"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Bubbled up via Org Chart
            </span>
          </div>

          {/* Sticky Sunken Header */}
          <div
            className="h-9 px-3 flex items-center gap-3 text-xs font-medium"
            style={{
              background: "var(--b-cement-100)",
              color: "var(--b-pitch-600)",
              borderBottom: "1px solid var(--b-line-card)",
            }}
          >
            <Checkbox
              checked={allSelected}
              indeterminate={someSelected && !allSelected}
              onChange={toggleAll}
              aria-label="Select all decisions"
            />
            <span className="flex-1">Decision &amp; escalation path</span>
            <span className="w-10 text-right">Age</span>
            <span className="w-36 text-right">Action</span>
          </div>

          <div
            className="divide-y"
            style={{ borderColor: "var(--b-line-card)" }}
          >
            {filtered.length === 0 ? (
              <div
                className="p-8 text-center text-xs"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Nothing waiting in Needs you right now.
              </div>
            ) : (
              filtered.map((item: NeedsYouRecord) => {
                const isChecked = selectedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className="px-3 py-3 flex flex-wrap sm:flex-nowrap items-center gap-3 text-xs transition-colors"
                    style={
                      isChecked
                        ? { background: "var(--b-selected-bg)" }
                        : undefined
                    }
                  >
                    <Checkbox
                      checked={isChecked}
                      onChange={() => toggleSelect(item.id)}
                      aria-label={`Select ${item.title}`}
                    />
                    <div
                      className="w-8 h-8 rounded-(--b-radius) flex items-center justify-center shrink-0"
                      style={
                        item.financial
                          ? {
                              background: "var(--b-red-100)",
                              color: "var(--b-danger-ink)",
                            }
                          : {
                              background: "var(--b-blueprint-50)",
                              color: "var(--b-blueprint)",
                            }
                      }
                    >
                      <FaIcon
                        name={
                          item.financial
                            ? "lock"
                            : item.category === "product"
                              ? "code"
                              : "send"
                        }
                        className="w-4 h-4"
                      />
                    </div>
                    <div className="flex-1 min-w-[180px] space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {item.title}
                        </span>
                        <Badge tone={item.financial ? "danger" : "plain"}>
                          {item.kind}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-blueprint)" }}
                        >
                          {item.escalationPath.map((h) => h.name).join(" → ")}
                        </span>
                        <span style={{ color: "var(--b-pitch-500)" }}>
                          · {item.meta}
                        </span>
                      </div>
                    </div>
                    <span
                      className="w-10 text-right tabular-nums"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {relativeAge(item.createdAt)}
                    </span>
                    <div className="flex items-center justify-end gap-1.5 shrink-0">
                      {!item.financial && (
                        <Btn
                          severity="secondary"
                          size="xs"
                          action={() =>
                            decideEscalation(item.id, "approve", true)
                          }
                          title={`Approve and don't ask again in ${item.scope}`}
                        >
                          Trust {item.scope}
                        </Btn>
                      )}
                      <Btn
                        severity={item.financial ? "secondary" : "info"}
                        size="xs"
                        action={() =>
                          decideEscalation(item.id, "approve", false)
                        }
                      >
                        Approve
                      </Btn>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Floating Release 1010 Capsule Bulk Selection Bar */}
          {selectedIds.size > 0 && (
            <div
              className="p-2.5 flex justify-center"
              style={{
                background: "var(--b-cement-100)",
                borderTop: "1px solid var(--b-line-card)",
              }}
            >
              <div
                className="inline-flex items-center gap-3 px-4 py-1.5 rounded-full text-xs"
                style={{
                  background: "var(--b-header-bg)",
                  color: "var(--b-header-fg)",
                  boxShadow: "var(--b-shadow-md)",
                }}
              >
                <span className="tabular-nums font-medium">
                  {selectedIds.size} selected
                </span>
                <Btn
                  severity="bolster"
                  size="xs"
                  action={approveSelectedEligible}
                >
                  Approve eligible
                </Btn>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-xs opacity-75 hover:opacity-100"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Working Now + Collapsible Handled Today */}
        <div className="lg:col-span-4 space-y-3">
          <div className="b-card p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="b-h text-sm">Working now</span>
              <Badge tone="warn">{workingAgents.length} active</Badge>
            </div>
            {workingAgents.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
                All agents are idle.
              </p>
            ) : (
              <div className="space-y-2.5">
                {workingAgents.map((a, idx) => (
                  <div key={a.id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span
                        className="font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {a.handle}
                      </span>
                      <span
                        className="tabular-nums"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {a.harness}
                      </span>
                    </div>
                    <div
                      className="truncate"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {a.task}
                    </div>
                    <div
                      className="h-1.5 rounded-full overflow-hidden"
                      style={{ background: "var(--b-cement-200)" }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${55 + ((idx * 17) % 35)}%`,
                          background: "var(--b-blueprint)",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="b-card p-3.5 space-y-2">
            <button
              type="button"
              onClick={() => setHandledOpen((v) => !v)}
              className="w-full flex items-center justify-between text-left"
            >
              <span className="flex items-center gap-1.5 b-h text-sm">
                <span className="inline-flex h-4 w-4 items-center justify-center">
                  <FaIcon
                    name="chevronRight"
                    className={`w-3 h-3 transition-transform duration-200 motion-reduce:transition-none ${
                      handledOpen ? "rotate-90" : ""
                    }`}
                  />
                </span>
                Handled today
              </span>
              <span
                className="text-xs tabular-nums"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {handled.length}
              </span>
            </button>
            {handledOpen && (
              <div className="space-y-2 pt-1 text-xs">
                {handled.slice(0, 5).map((h) => (
                  <div key={h.id} className="flex items-start gap-2">
                    <FaIcon
                      name="check"
                      className="w-3.5 h-3.5 mt-0.5 shrink-0"
                      style={{ color: "var(--b-green-900, #1f8a5b)" }}
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        className="font-medium truncate"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {h.title}
                      </div>
                      <div style={{ color: "var(--b-pitch-500)" }}>
                        {h.escalationPath.map((p) => p.name).join(" → ")} ·{" "}
                        {h.decidedBy ?? "Handled"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
