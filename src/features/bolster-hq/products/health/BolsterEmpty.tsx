import type { ReactNode } from "react";
import { PageNeeds } from "../../apps/AppNeeds";
import { openApp, useConnections } from "../../apps/useApps";
import { useMay } from "../../lib/permissions";
import { Empty } from "../parts";

/** A part of Health that stays empty until Bolster's server sends something, with the next
    thing to do about it: connect it, or look up what it has to send. */
export function BolsterEmpty({ children }: { children: ReactNode }) {
  const mayConnect = useMay("admin");
  const connected = useConnections("bolster").length > 0;
  return (
    <div className="space-y-4">
      <PageNeeds page="usage" />
      <Empty
        action={
          mayConnect &&
          connected && (
            <button
              type="button"
              onClick={() => openApp("bolster")}
              className="b-btn b-btn-secondary"
            >
              What Bolster has to send
            </button>
          )
        }
      >
        {children}
      </Empty>
    </div>
  );
}
