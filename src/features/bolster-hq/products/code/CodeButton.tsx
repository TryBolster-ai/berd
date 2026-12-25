import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { Change, Product } from "../types";
import { mayBeCoded, openProduct } from "../useProducts";
import { whyNotCoded } from "../work/changes";

/** Takes a change to the Code tab, to be coded on this person's own computer. Nothing
    begins and nobody loses it by pressing this: the tab says what will happen, or that it
    needs the desktop app. So it shows in a browser too, where people learn that way that
    it exists. It works while the product is paused, because that stops only what HQ does
    by itself. It does not show for a change that cannot be taken now, such as a merged one.
    It used to lead to a page that only said so. */
export function CodeButton({
  change,
  product,
  className = "b-btn b-btn-secondary",
}: {
  change: Change;
  product: Product;
  className?: string;
}) {
  const me = useBolsterHqStore((s) => s.currentUserId);
  if (!product.mayDecide || !mayBeCoded(product) || whyNotCoded(change))
    return null;
  const { status, coder } = change;
  const isTheirs = status === "coding" && coder?.personId !== me;
  // One that somebody coded and stopped is not built anew, so it does not say so.
  const isNew = !coder && ["suggested", "plan", "stuck"].includes(status);
  const words = isTheirs
    ? "Take it over on my computer"
    : isNew
      ? "Build it on my computer"
      : "Continue on my computer";
  return (
    <button
      type="button"
      onClick={() =>
        openProduct(product.id, { tab: "code", codingId: change.id })
      }
      className={className}
    >
      {words}
    </button>
  );
}
