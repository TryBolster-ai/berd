import { useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { Muted } from "../products/parts";
import { Btn } from "../ui";
import type { QcCheckItem } from "./types";

const GROUP_LABEL: Record<QcCheckItem["group"], string> = {
  automated: "Automated tests",
  flow: "User flow (corrected)",
  criteria: "Acceptance criteria",
  blast: "Blast radius",
};

const GROUP_ORDER: QcCheckItem["group"][] = [
  "automated",
  "flow",
  "criteria",
  "blast",
];

/** Shared compact, click-to-expand QC checklist used across Request Detail, QC runs,
    and the Deploy modal so every change produces one consistent, permanent QC record. */
export function QcChecklist({
  items,
  title = "QC checklist",
  subtitle,
  compact = false,
  onObserve,
  onRerun,
}: {
  items: QcCheckItem[];
  title?: string;
  subtitle?: string;
  compact?: boolean;
  onObserve?: (item: QcCheckItem) => void;
  onRerun?: () => Promise<void> | void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const toggle = (id: string) =>
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  const doneCount = items.filter(
    (i) => i.status === "succeeded" || i.status === "corrected",
  ).length;
  const total = items.length;

  const grouped = GROUP_ORDER.map((group) => ({
    group,
    label: GROUP_LABEL[group],
    rows: items.filter((i) => i.group === group),
  })).filter((g) => g.rows.length > 0);

  return (
    <section
      aria-label={title}
      className="rounded-(--b-radius-card) overflow-hidden"
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${
          compact ? "px-3.5 py-2.5" : "px-4 sm:px-5 py-3"
        }`}
        style={{ borderBottom: "1px solid var(--b-line-card)" }}
      >
        <div className="min-w-0 flex items-center gap-2">
          <h3
            className={compact ? "text-xs font-medium" : "b-h text-sm"}
            style={{ color: "var(--b-pitch)" }}
          >
            {title}
          </h3>
          <span
            className="text-xs tabular-nums"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {doneCount}/{total} passed
          </span>
          {subtitle && (
            <Muted className="hidden sm:inline truncate">· {subtitle}</Muted>
          )}
        </div>
        {onRerun && (
          <Btn
            size="sm"
            severity="secondary"
            action={async () => {
              await onRerun();
            }}
          >
            <FaIcon name="refresh" className="w-3 h-3" />
            Re-run QC
          </Btn>
        )}
      </div>

      {total === 0 ? (
        <div
          className="px-4 py-3 text-xs"
          style={{ color: "var(--b-pitch-600)" }}
        >
          No QC checks recorded yet.
        </div>
      ) : (
        <div className="divide-y divide-(--b-line-card)">
          {grouped.map(({ group, label, rows }) => (
            <div key={group}>
              <div
                className="px-3.5 sm:px-4 py-1.5 text-[11px] font-medium"
                style={{
                  background: "var(--b-cement-100)",
                  color: "var(--b-pitch-600)",
                }}
              >
                {label}
              </div>
              <div className="divide-y divide-(--b-line-card)">
                {rows.map((item) => {
                  const isOpen = Boolean(expanded[item.id]);
                  const hasDetails =
                    Boolean(item.meta) || (item.screenshots?.length ?? 0) > 0;
                  return (
                    <div key={item.id}>
                      <div
                        className={`flex items-center gap-2.5 ${
                          compact ? "px-3 py-2" : "px-4 py-2.5"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => hasDetails && toggle(item.id)}
                          aria-expanded={hasDetails ? isOpen : undefined}
                          disabled={!hasDetails}
                          className="w-4 h-4 grid place-items-center shrink-0 disabled:opacity-40"
                          style={{ color: "var(--b-pitch-600)" }}
                        >
                          <FaIcon
                            name="chevronRight"
                            className={`w-2.5 h-2.5 transition-transform duration-200 motion-reduce:transition-none ${
                              isOpen ? "rotate-90" : ""
                            }`}
                          />
                        </button>

                        <StatusIcon status={item.status} />

                        <button
                          type="button"
                          onClick={() => hasDetails && toggle(item.id)}
                          className="flex-1 min-w-0 text-left text-xs sm:text-sm truncate"
                          style={{
                            color:
                              item.status === "queued"
                                ? "var(--b-pitch-600)"
                                : "var(--b-pitch)",
                            fontWeight: item.status === "running" ? 500 : 400,
                          }}
                        >
                          {item.title}
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          {(item.screenshots?.length ?? 0) > 0 && (
                            <span
                              className="hidden sm:inline-flex items-center gap-1 text-[11px] tabular-nums"
                              style={{ color: "var(--b-pitch-600)" }}
                            >
                              <FaIcon name="image" className="w-3 h-3" />
                              {item.screenshots?.length}
                            </span>
                          )}
                          {item.status === "running" && onObserve ? (
                            <button
                              type="button"
                              onClick={() => onObserve(item)}
                              className="b-btn b-btn-info h-6 px-2 text-xs"
                            >
                              <FaIcon name="eye" className="w-3 h-3" />
                              Observe live
                            </button>
                          ) : (
                            <StatusBadge status={item.status} />
                          )}
                        </div>
                      </div>

                      {isOpen && hasDetails && (
                        <div
                          className="px-10 pb-3 pt-1 space-y-2 text-xs"
                          style={{
                            background: "var(--b-cement-100)",
                            color: "var(--b-pitch-600)",
                          }}
                        >
                          {item.meta && <p>{item.meta}</p>}
                          {(item.screenshots?.length ?? 0) > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {item.screenshots?.map((shot) => (
                                <div
                                  key={`${item.id}-${shot}`}
                                  className="rounded-(--b-radius) px-2.5 py-2 flex items-center gap-2 text-xs"
                                  style={{
                                    background: "var(--b-white)",
                                    border: "1px solid var(--b-line-card)",
                                    color: "var(--b-pitch)",
                                  }}
                                >
                                  <FaIcon
                                    name="image"
                                    className="w-3.5 h-3.5 shrink-0"
                                    style={{ color: "var(--b-pitch-600)" }}
                                  />
                                  <span className="truncate max-w-56">
                                    {shot}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function StatusIcon({ status }: { status: QcCheckItem["status"] }) {
  if (status === "succeeded") {
    return (
      <span
        aria-hidden
        className="w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0"
        style={{
          border: "1px solid var(--b-line-input)",
          color: "var(--b-pitch-600)",
        }}
      >
        <FaIcon name="check" className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (status === "corrected") {
    return (
      <span
        aria-hidden
        className="w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0"
        style={{
          background: "var(--b-warn-bg)",
          color: "var(--b-warn-ink)",
        }}
      >
        <FaIcon name="sparkles" className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (status === "running") {
    return (
      <span
        aria-hidden
        className="w-4 h-4 inline-flex items-center justify-center shrink-0"
        style={{ color: "var(--b-focus)" }}
      >
        <FaIcon name="refresh" spin className="w-3 h-3" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className="w-4 h-4 inline-flex items-center justify-center shrink-0"
      style={{ color: "var(--b-pitch-500)" }}
    >
      <FaIcon name="clock" className="w-3 h-3" />
    </span>
  );
}

function StatusBadge({ status }: { status: QcCheckItem["status"] }) {
  const styles: Record<
    QcCheckItem["status"],
    { label: string; bg: string; color: string }
  > = {
    succeeded: {
      label: "Succeeded",
      bg: "var(--b-cement-100)",
      color: "var(--b-pitch-600)",
    },
    corrected: {
      label: "Corrected",
      bg: "var(--b-warn-bg)",
      color: "var(--b-warn-ink)",
    },
    running: {
      label: "Running",
      bg: "var(--b-selected-bg)",
      color: "var(--b-focus)",
    },
    queued: {
      label: "Queued",
      bg: "var(--b-cement-100)",
      color: "var(--b-pitch-500)",
    },
  };
  const s = styles[status];
  return (
    <span
      className="px-2 py-0.5 rounded-full text-[11px] font-medium"
      style={{ background: s.bg, color: s.color }}
    >
      {s.label}
    </span>
  );
}
