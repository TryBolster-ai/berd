import { FaIcon } from "../components/FaIcon";
import type { DeliveryStatus } from "../types";

/** Says when a message has not reached the others yet. */
export function DeliveryPill({ status }: { status?: DeliveryStatus }) {
  if (!status || status === "sent") return null;
  const failed = status === "failed";
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium"
      style={{
        background: failed ? "var(--b-red-100)" : "var(--b-orange-100)",
        color: failed ? "var(--b-danger-ink)" : "var(--b-orange-900)",
      }}
    >
      <FaIcon name="clock" className="w-2.5 h-2.5" />
      <span>
        {status === "queued"
          ? "Queued offline"
          : status === "syncing"
            ? "Syncing…"
            : "Retry needed"}
      </span>
    </span>
  );
}
