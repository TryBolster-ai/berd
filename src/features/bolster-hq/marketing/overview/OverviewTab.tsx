import { CountNote } from "../CountNote";
import { moneyIn } from "../format";
import { Help } from "../parts";
import type { MarketingHub, MarketingTabId } from "../types";
import { useCounting } from "../useCounting";
import { HookHoldChart } from "./HookHoldChart";
import { Kpis } from "./Kpis";
import { NetworkTable } from "./NetworkTable";
import { NextMoves } from "./NextMoves";

/** What ads cost and brought in, which ones work, and what to do next. */
export function OverviewTab({
  hub,
  onOpenAd,
  onGoTo,
}: {
  hub: MarketingHub;
  onOpenAd: (id: string) => void;
  onGoTo: (tab: MarketingTabId) => void;
}) {
  const { numbers, count } = useCounting(hub);
  const other = Object.entries(numbers?.otherCurrencies ?? {});
  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-5">
      <CountNote hub={hub} onSetup={() => onGoTo("setup")} />
      <Kpis hub={hub} numbers={numbers} count={count} />
      {other.length > 0 && (
        <Help>
          Not in these sums, because they are in another currency:{" "}
          {other.map(([code, sum]) => moneyIn(code)(sum)).join(", ")}
        </Help>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <HookHoldChart creatives={hub.creatives} onOpen={onOpenAd} />
        <NextMoves hub={hub} onOpenAd={onOpenAd} onGoTo={onGoTo} />
      </div>
      <NetworkTable
        hub={hub}
        numbers={numbers}
        count={count}
        onAll={() => onGoTo("channels")}
      />
    </div>
  );
}
