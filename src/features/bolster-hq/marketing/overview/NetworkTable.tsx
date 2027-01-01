import { Badge } from "../../ui";
import { count as amount, moneyIn, times } from "../format";
import { HEAD_ROW, PlatformDot, QUIET, ROW, STRONG, TH } from "../parts";
import {
  type AdPlatformId,
  type MarketingHub,
  type MarketingNumbers,
  PLATFORM_BY_ID,
  type Sums,
} from "../types";
import type { Count } from "../useCounting";

/** The ad networks side by side, with both counts of what they brought in. */
export function NetworkTable({
  hub,
  numbers,
  count,
  onAll,
}: {
  hub: MarketingHub;
  numbers: MarketingNumbers | undefined;
  count: Count;
  onAll: () => void;
}) {
  const money = moneyIn(hub.currency);
  const rows = (
    Object.entries(numbers?.platforms ?? {}) as [AdPlatformId, Sums][]
  ).sort(([, a], [, b]) => b.spend - a.spend);
  if (!rows.length) return null;
  return (
    <section aria-label="By network" className="b-card overflow-hidden">
      <div className="px-4 h-11 flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium" style={STRONG}>
          By network
        </h2>
        <button
          type="button"
          onClick={onAll}
          className="text-xs font-medium hover:underline"
          style={{ color: "var(--b-blueprint-400)" }}
        >
          All campaigns
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr style={HEAD_ROW}>
              <th className={`${TH} text-left pl-4`}>Network</th>
              <th className={`${TH} text-right`}>Spend</th>
              <th className={`${TH} text-right`}>Sales</th>
              <th className={`${TH} text-right`}>Brought in</th>
              <th className={`${TH} text-right`}>Cost of a sale</th>
              <th className={`${TH} text-right`}>Network says</th>
              <th className={`${TH} text-right pr-4`}>HQ counts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, sums]) => (
              <tr key={id} style={ROW}>
                <th scope="row" className="px-4 py-2.5 text-left font-medium">
                  <span className="flex items-center gap-2" style={STRONG}>
                    <PlatformDot id={id} />
                    {PLATFORM_BY_ID[id].label}
                  </span>
                </th>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {money(sums.spend)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {amount(count.orders(sums))}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {money(count.revenue(sums))}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {money(count.cpa(sums))}
                </td>
                <td
                  className="px-3 py-2.5 text-right tabular-nums"
                  style={QUIET}
                >
                  {times(sums.networkRoas)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  <Roas
                    value={numbers?.countedFrom ? sums.roas : null}
                    target={hub.targetRoas}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** How many times its cost something brought in, marked when that is below the target. */
export const Roas = ({
  value,
  target,
}: {
  value: number | null;
  target: number;
}) =>
  value !== null && value < target ? (
    <Badge tone="warn">{times(value)}</Badge>
  ) : (
    <span className="font-medium" style={STRONG}>
      {times(value)}
    </span>
  );
