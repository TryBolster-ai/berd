import { day } from "../products/parts";
import { Help } from "./parts";
import type { MarketingHub } from "./types";
import { useCounting } from "./useCounting";

/** Says how far the sales on a screen can be trusted, for as long as there is something to
    say: nobody counts them but the ad networks, or HQ began to count them part of the way
    through these days, so that the return looks lower than it is. */
export function CountNote({
  hub,
  onSetup,
}: {
  hub: MarketingHub;
  onSetup: () => void;
}) {
  const { numbers, count, canCount } = useCounting(hub);
  if (!numbers || !hub.accounts.length) return null;
  if (!canCount)
    return (
      <Help>
        Sales here are what the ad networks say of themselves.{" "}
        {hub.commissionConfig.stripeConnectionId ? (
          "HQ counts them itself from the first payment that Stripe tells it about."
        ) : (
          <>
            <button
              type="button"
              onClick={onSetup}
              className="font-medium hover:underline"
              style={{ color: "var(--b-blueprint-400)" }}
            >
              Link Stripe or add the website tag
            </button>{" "}
            for HQ to count them itself.
          </>
        )}
      </Help>
    );
  const since = numbers.countedSince;
  if (count.counting !== "hq" || !since || since <= numbers.from) return null;
  return (
    <Help>
      HQ counts sales since {day(since)}. What the ads brought in before then is
      missing here, so the return looks lower than it is.
    </Help>
  );
}
