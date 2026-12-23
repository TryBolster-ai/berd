import { useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { NavRow } from "../components/sidebar/NavRow";
import { SidebarSection } from "../components/sidebar/SidebarSection";
import { useMay } from "../lib/permissions";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { AddProductDialog } from "./AddProductDialog";
import { YouCount } from "./parts";
import {
  openAllProducts,
  openProduct,
  openSystems,
  useProducts,
} from "./useProducts";

/* Only products that have a product manager, or are getting one. The others are one
   click away under All products, or a long list would push the channels off screen. */
export function SidebarProducts({ title }: { title: string }) {
  const home = useProducts((s) => s.home);
  const place = useProducts((s) => s.place);
  const shown = useBolsterHqStore((s) => s.view === "product");
  const mayAdd = useMay("admin");
  const [adding, setAdding] = useState(false);
  if (!home) return null;

  const openId = shown && place.page === "product" ? place.productId : null;
  const listed = home.products.filter(
    (p) => p.stage !== "off" || p.id === openId,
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
            className="p-1 rounded-(--b-radius) b-hover-btn"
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
      {listed.map((p) => (
        <NavRow
          key={p.id}
          icon={<FaIcon name="box" className="w-4 h-4 shrink-0" />}
          label={p.name}
          active={p.id === openId}
          onClick={() => openProduct(p.id)}
          end={<YouCount count={p.needsYou} />}
        />
      ))}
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
