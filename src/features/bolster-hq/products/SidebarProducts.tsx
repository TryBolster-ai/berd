import { Fragment, useState } from "react";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { NavRow } from "../components/sidebar/NavRow";
import { SidebarSection } from "../components/sidebar/SidebarSection";
import { useMay } from "../lib/permissions";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { AddProductDialog } from "./AddProductDialog";
import {
  type LocalChangeAttention,
  type LocalChangeSummary,
  needsYouNow,
  useLocalChangesSummary,
} from "../store/localChangesSummary";
import { YouCount } from "./parts";
import {
  isListed,
  openAllProducts,
  openProduct,
  openSystems,
  useProducts,
} from "./useProducts";

const ATTENTION_ICON: Record<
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

/** The products `isListed` names, any product with active changes on this computer, and the
    one that is open, with each local change shown right under its product. */
export function SidebarProducts({ title }: { title: string }) {
  const home = useProducts((s) => s.home);
  const place = useProducts((s) => s.place);
  const shown = useBolsterHqStore((s) => s.view === "product");
  const localItems = useLocalChangesSummary((s) => s.items);
  const mayAdd = useMay("admin");
  const [adding, setAdding] = useState(false);
  if (!home) return null;

  const openId = shown && place.page === "product" ? place.productId : null;
  const activeCodingId =
    shown && place.page === "product" && place.tab === "code"
      ? place.codingId
      : undefined;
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
      {listed.map((p) => {
        const changesHere = byProduct.get(p.id) ?? [];
        const localUrgent = changesHere.filter((c) =>
          needsYouNow(c.attention),
        ).length;
        return (
          <Fragment key={p.id}>
            <NavRow
              icon={<FaIcon name="box" className="w-4 h-4 shrink-0" />}
              label={p.name}
              active={p.id === openId && !activeCodingId}
              onClick={() => openProduct(p.id)}
              end={<YouCount count={p.needsYou + localUrgent} />}
            />
            {changesHere.map((item) => (
              <LocalChangeNavRow
                key={item.changeId}
                item={item}
                active={activeCodingId === item.changeId}
              />
            ))}
          </Fragment>
        );
      })}
      <NavRow
        icon={<FaIcon name="brush" className="w-4 h-4 shrink-0" />}
        label="Design systems"
        active={shown && place.page === "systems"}
        onClick={() => openSystems()}
      />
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
  const { icon, color, spin } = ATTENTION_ICON[item.attention];
  const urgent = needsYouNow(item.attention);
  return (
    <button
      type="button"
      aria-current={active || undefined}
      title={`${item.title} — ${item.status}`}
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
            color: active ? undefined : (color ?? "var(--b-pitch-500)"),
          }}
        />
        <span className={`truncate ${urgent ? "font-medium" : ""}`}>
          {item.title}
        </span>
      </span>
      <span
        className="text-[11px] shrink-0 truncate max-w-24"
        style={{
          color: active
            ? "inherit"
            : urgent
              ? (color ?? "var(--b-pitch)")
              : "var(--b-pitch-500)",
        }}
      >
        {item.status}
      </span>
    </button>
  );
}
