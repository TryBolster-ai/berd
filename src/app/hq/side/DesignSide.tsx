import { useCallback } from "react";
import { create } from "zustand";
import { DesignBoard } from "@/features/bolster-hq/products/design/DesignBoard";
import type {
  Change,
  ProductDetail,
} from "@/features/bolster-hq/products/types";
import { openProduct } from "@/features/bolster-hq/products/useProducts";
import { Markable } from "./Markable";

/** The mock-up that is open beside each change, by the id of the change. An empty one is the
    canvas with none open. Kept while HQ is open, so that looking at another tab does not
    lose it. */
const useOpenSeries = create<Record<string, { seriesId?: string }>>(() => ({}));

/** The product's canvas, open on the mock-up this change was made from. It is the same canvas
    as on the product's Design tab, so its own pen speaks to the product manager, who draws
    the mock-ups. "Mark up" above it speaks to the coding agent. */
export function DesignSide({
  detail,
  change,
}: {
  detail: ProductDetail;
  change: Change;
}) {
  const { id } = change;
  const open = useOpenSeries((s) => s[id]);
  // The canvas is drawn anew when it gets another function.
  const openSeries = useCallback(
    (seriesId: string | undefined) =>
      useOpenSeries.setState({ [id]: { seriesId } }),
    [id],
  );
  const ownSeries = detail.mockups.find(
    (mockup) => mockup.id === change.mockupId,
  )?.seriesId;
  return (
    <Markable of="the design canvas">
      <DesignBoard
        detail={detail}
        seriesId={open ? open.seriesId : ownSeries}
        onOpenSeries={openSeries}
        onOpenChat={() => openProduct(detail.product.id, { tab: "chat" })}
        isBeside
      />
    </Markable>
  );
}
