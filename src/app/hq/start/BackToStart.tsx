import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { openProduct } from "@/features/bolster-hq/products/useProducts";

/** Back to where work begins and everything that is under way is listed. An agent that is
    at it goes on. */
export function BackToStart({ productId }: { productId: string }) {
  return (
    <button
      type="button"
      onClick={() =>
        openProduct(productId, { tab: "code", codingId: undefined })
      }
      aria-label="Everything being coded"
      title="Everything being coded"
      className="b-icon-btn b-hover-btn shrink-0 -ml-1.5"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name="arrowLeft" className="w-4 h-4" />
    </button>
  );
}
