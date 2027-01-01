import type { Counting, MarketingHub, MarketingNumbers, Sums } from "./types";
import { useMarketing } from "./useMarketing";

/** One way to count, so that a screen does not have to know which it shows. */
export interface Count {
  counting: Counting;
  label: string;
  revenue: (sums: Sums) => number;
  orders: (sums: Sums) => number;
  roas: (sums: Sums) => number | null;
  cpa: (sums: Sums) => number | null;
}

const COUNTS: Record<Counting, Count> = {
  hq: {
    counting: "hq",
    label: "Counted by HQ",
    revenue: (s) => s.revenue,
    orders: (s) => s.orders,
    roas: (s) => s.roas,
    cpa: (s) => s.cpa,
  },
  networks: {
    counting: "networks",
    label: "Said by networks",
    revenue: (s) => s.value,
    orders: (s) => s.conversions,
    roas: (s) => s.networkRoas,
    cpa: (s) => s.networkCpa,
  },
};

/** The numbers of a hub and how they are counted. While HQ could not count a sale yet, it
    is what the networks say, whatever is chosen: a zero would look like no sales at all. */
export function useCounting(hub: MarketingHub): {
  numbers: MarketingNumbers | undefined;
  count: Count;
  canCount: boolean;
} {
  const numbers = useMarketing((s) => s.numbers[hub.id]);
  const chosen = useMarketing((s) => s.counting);
  const canCount = Boolean(numbers?.countedFrom);
  return { numbers, count: COUNTS[canCount ? chosen : "networks"], canCount };
}
