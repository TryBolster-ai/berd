import { useCallback } from "react";
import type { ProductDetail } from "../types";
import { openProduct } from "../useProducts";
import { DesignBoard } from "./DesignBoard";

/** The Design tab of a product. What is open there is part of HQ's place, so that a change
    can lead to its mock-up. */
export function DesignTab({
  detail,
  seriesId,
}: {
  detail: ProductDetail;
  seriesId?: string;
}) {
  const { id } = detail.product;
  const openSeries = useCallback(
    (series: string | undefined) =>
      openProduct(id, { tab: "design", seriesId: series }),
    [id],
  );
  return (
    <DesignBoard
      detail={detail}
      seriesId={seriesId}
      onOpenSeries={openSeries}
      onOpenChat={() => openProduct(id, { tab: "chat" })}
    />
  );
}
