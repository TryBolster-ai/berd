import { useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { Btn } from "../ui";
import { marketingApi } from "./api";
import { FormDialog, Help, STRONG } from "./parts";
import type { MarketingHub } from "./types";

/** Says that nothing here is real, for as long as that is so. Every company used to get
    these numbers, and nothing said that they were made up. */
export function SampleBanner({
  hub,
  onConnect,
}: {
  hub: MarketingHub;
  onConnect: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <div
      role="note"
      className="px-4 sm:px-7 py-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs"
      style={{
        background: "color-mix(in srgb, var(--b-orange-900) 12%, transparent)",
      }}
    >
      <FaIcon name="flask" className="w-3.5 h-3.5 shrink-0" />
      <span className="flex-1 min-w-48" style={STRONG}>
        This is sample data. None of these ads, sales or partners are real.
      </span>
      {hub.can.connect && (
        <Btn size="xs" severity="bolster" onClick={onConnect}>
          Link an ad account
        </Btn>
      )}
      {hub.can.manage && (
        <Btn size="xs" onClick={() => setAsking(true)}>
          Start empty
        </Btn>
      )}
      {asking && (
        <FormDialog
          title="Start empty"
          action="Delete the samples"
          danger
          onDo={() => marketingApi.startOwn(hub.id)}
          onClose={() => setAsking(false)}
        >
          <Help>
            The sample ads, campaigns, ideas and partners are deleted, and what
            was made from them. What people added themselves stays, and so do
            the rules.
          </Help>
        </FormDialog>
      )}
    </div>
  );
}
