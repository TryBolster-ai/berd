import { Fragment, useEffect, useRef, useState } from "react";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { NavRow } from "../components/sidebar/NavRow";
import { SidebarSection } from "../components/sidebar/SidebarSection";
import { useOpenFolders } from "../files/drive/openFolders";
import { useMay } from "../lib/permissions";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { isOpenIn, setOpen } from "../stuff/useStuff";
import { AddProductDialog } from "./AddProductDialog";
import {
  type LocalChangeAttention,
  type LocalChangeSummary,
  type LocalCiStatus,
  type LocalCommitState,
  needsYouNow,
  useLocalChangesSummary,
} from "../store/localChangesSummary";
import { YouCount } from "./parts";
import {
  isListed,
  openAllProducts,
  openAllRequests,
  openProduct,
  useProducts,
} from "./useProducts";

export const ATTENTION_ICON: Record<
  LocalChangeAttention,
  { icon: FaIconName; color?: string; spin?: boolean }
> = {
  waiting: { icon: "hand", color: "var(--b-orange-900)" },
  cutOff: { icon: "pause", color: "var(--b-orange-900)" },
  finished: { icon: "sparkles", color: "var(--b-pitch)" },
  problems: { icon: "warning", color: "var(--b-red-900)" },
  ready: { icon: "check", color: "var(--b-green-900)" },
  working: { icon: "refresh", spin: true },
  idle: { icon: "code" },
};

/** Commit/progress status shown on product session rows in the Stuff sidebar so people
    can tell at a glance whether a session is committed, uncommitted, or in progress. */
export const COMMIT_STATE_ICON: Record<
  LocalCommitState,
  { icon: FaIconName; color: string; spin?: boolean; label: string }
> = {
  in_progress: {
    icon: "refresh",
    color: "var(--b-blue-800, var(--b-pitch-600))",
    spin: true,
    label: "In progress",
  },
  uncommitted: {
    icon: "pencil",
    color: "var(--b-orange-900)",
    label: "Uncommitted",
  },
  committed: {
    icon: "checkCircle",
    color: "var(--b-green-900)",
    label: "Committed",
  },
};

const CI_STATUS_BADGE: Record<
  LocalCiStatus,
  { icon: FaIconName; color: string; spin?: boolean; fallbackLabel: string }
> = {
  running: {
    icon: "refresh",
    color: "var(--b-blue-800, var(--b-focus))",
    spin: true,
    fallbackLabel: "Deploy running",
  },
  passed: {
    icon: "check",
    color: "var(--b-green-900)",
    fallbackLabel: "CI passed",
  },
  failed: {
    icon: "warning",
    color: "var(--b-red-900)",
    fallbackLabel: "CI failed",
  },
};

function CiIndicator({
  status,
  label,
  active,
}: {
  status?: LocalCiStatus;
  label?: string;
  active?: boolean;
}) {
  if (!status) return null;
  const spec = CI_STATUS_BADGE[status];
  return (
    <span
      role="img"
      title={label ?? spec.fallbackLabel}
      aria-label={label ?? spec.fallbackLabel}
      className="inline-flex items-center shrink-0"
      style={{ color: active ? "inherit" : spec.color }}
    >
      <FaIcon name={spec.icon} spin={spec.spin} className="w-3 h-3" />
    </span>
  );
}

/** The products `isListed` names, any product with active changes on this computer, and the
    one that is open, with each local change shown right under its product. */
export function SidebarProducts({ title }: { title: string }) {
  const home = useProducts((s) => s.home);
  const place = useProducts((s) => s.place);
  const shown = useBolsterHqStore((s) => s.view === "product");
  const localItems = useLocalChangesSummary((s) => s.items);
  const kept = useOpenFolders();
  const isOpen = isOpenIn(kept);
  const mayAdd = useMay("admin");
  const [adding, setAdding] = useState(false);

  const activeCodingId =
    shown && place.page === "product" && place.tab === "code"
      ? place.codingId
      : undefined;
  const openedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!activeCodingId || openedFor.current === activeCodingId) return;
    const item = localItems.find((c) => c.changeId === activeCodingId);
    if (!item) return;
    openedFor.current = activeCodingId;
    setOpen(`product:${item.productId}`, true);
  }, [activeCodingId, localItems]);

  if (!home) return null;

  const openId = shown && place.page === "product" ? place.productId : null;
  const byProduct = new Map<string, LocalChangeSummary[]>();
  for (const item of localItems) {
    const group = byProduct.get(item.productId) ?? [];
    group.push(item);
    byProduct.set(item.productId, group);
  }
  const listed = home.products.filter(
    (p) => isListed(p) || p.id === openId || byProduct.has(p.id),
  );
  // What waits on a product that is not listed here, such as unsorted bugs.
  const elsewhere = home.unsorted.length;

  return (
    <SidebarSection
      id="products"
      title={title}
      action={
        mayAdd && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            aria-label="Add a product"
            title="Add a product"
            className="b-icon-btn b-icon-btn-sm b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="plus" className="w-3.5 h-3.5" />
          </button>
        )
      }
    >
      <NavRow
        icon={<FaIcon name="grid" className="w-4 h-4 shrink-0" />}
        label="All products"
        active={shown && place.page === "all"}
        onClick={openAllProducts}
        end={<YouCount count={elsewhere} />}
      />
      <NavRow
        icon={<FaIcon name="listCheck" className="w-4 h-4 shrink-0" />}
        label="All requests & builds"
        active={shown && place.page === "requests"}
        onClick={() => openAllRequests()}
      />
      {listed.map((p) => {
        const changesHere = byProduct.get(p.id) ?? [];
        const hasChanges = changesHere.length > 0;
        const productTreeId = `product:${p.id}`;
        const open = hasChanges && isOpen(productTreeId);
        const localUrgent = changesHere.filter((c) =>
          needsYouNow(c.attention),
        ).length;
        const productCiStatus: LocalCiStatus | undefined = changesHere.some(
          (c) => c.ciStatus === "running",
        )
          ? "running"
          : changesHere.some((c) => c.ciStatus === "failed")
            ? "failed"
            : undefined;
        const active = p.id === openId && (!activeCodingId || !open);
        const count = p.needsYou + localUrgent;
        const openHere = () => {
          if (hasChanges && !open) setOpen(productTreeId, true);
          openProduct(p.id, { codingId: undefined });
        };
        return (
          <Fragment key={p.id}>
            {hasChanges ? (
              <div
                className="w-full flex items-center gap-0.5 pl-1 pr-2.5 py-1.5 rounded-(--b-radius) text-sm leading-5 transition"
                style={
                  active
                    ? {
                        background: "var(--b-nav-active-bg)",
                        color: "var(--b-nav-active-fg)",
                      }
                    : { color: "var(--b-pitch)" }
                }
              >
                <button
                  type="button"
                  aria-label={`${open ? "Close" : "Open"} ${p.name}`}
                  aria-expanded={open}
                  onClick={() => setOpen(productTreeId, !open)}
                  className="w-5 h-6 grid place-items-center shrink-0 rounded-(--b-radius-control)"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  <FaIcon
                    name="chevronRight"
                    className={`w-2.5 h-2.5 transition-transform ${open ? "rotate-90" : ""}`}
                  />
                </button>
                <button
                  type="button"
                  aria-current={active || undefined}
                  onClick={openHere}
                  className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left font-medium"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <FaIcon name="box" className="w-4 h-4 shrink-0" />
                    <span className="truncate">{p.name}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <CiIndicator status={productCiStatus} active={active} />
                    <YouCount count={count} />
                  </span>
                </button>
              </div>
            ) : (
              <NavRow
                icon={<FaIcon name="box" className="w-4 h-4 shrink-0" />}
                label={p.name}
                active={active}
                onClick={openHere}
                end={<YouCount count={count} />}
              />
            )}
            {open &&
              changesHere.map((item) => (
                <LocalChangeNavRow
                  key={item.changeId}
                  item={item}
                  active={activeCodingId === item.changeId}
                />
              ))}
          </Fragment>
        );
      })}
      {adding && <AddProductDialog onClose={() => setAdding(false)} />}
    </SidebarSection>
  );
}

function LocalChangeNavRow({
  item,
  active,
}: {
  item: LocalChangeSummary;
  active: boolean;
}) {
  const { icon, color, spin, label } = COMMIT_STATE_ICON[item.commitState];
  const urgent = needsYouNow(item.attention);
  const branchSuffix = item.deployedBranch ? ` · ${item.deployedBranch}` : "";
  return (
    <button
      type="button"
      aria-current={active || undefined}
      title={`${item.title} — ${label} · ${item.status}${branchSuffix}`}
      onClick={() =>
        openProduct(item.productId, { tab: "code", codingId: item.changeId })
      }
      className="w-full flex items-center justify-between gap-2 pl-7 pr-2.5 py-1.5 rounded-(--b-radius) text-xs leading-4 text-left transition"
      style={
        active
          ? {
              background: "var(--b-nav-active-bg)",
              color: "var(--b-nav-active-fg)",
            }
          : { color: "var(--b-pitch)" }
      }
    >
      <span className="flex items-center gap-2 min-w-0">
        <FaIcon
          name={icon}
          spin={spin}
          className="w-3 h-3 shrink-0"
          style={{
            color: active ? undefined : color,
          }}
        />
        <span className={`truncate ${urgent ? "font-medium" : ""}`}>
          {item.title}
        </span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        <CiIndicator
          status={item.ciStatus}
          label={item.ciLabel}
          active={active}
        />
        <span
          className="text-[11px] truncate max-w-24"
          style={{
            color: active ? "inherit" : urgent ? color : "var(--b-pitch-500)",
          }}
        >
          {item.status}
        </span>
      </span>
    </button>
  );
}
