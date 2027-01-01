import { useState } from "react";
import { Badge, Btn } from "../../ui";
import { marketingApi } from "../api";
import { moneyIn } from "../format";
import { FormDialog, Help, Problem } from "../parts";
import type { MarketingHub, Partner } from "../types";

/**
 * Where paying a partner is, and the next step. Somebody asks, an admin approves it in
 * "Needs you", and then either HQ sends it with Stripe or somebody pays it as the company
 * always does and says so here.
 */
export function Payout({
  hub,
  partner,
}: {
  hub: MarketingHub;
  partner: Partner;
}) {
  const [marking, setMarking] = useState(false);
  const { id, name, pendingPayout: pending, unpaidCommissionUsd } = partner;
  const money = moneyIn(hub.currency, { exact: true });

  if (!pending)
    return hub.can.manage && !hub.sample && unpaidCommissionUsd > 0 ? (
      <Btn
        size="xs"
        aria-label={`Pay ${name}`}
        title="An admin approves it in Needs you first"
        action={() => marketingApi.askForPayout(hub.id, id)}
      >
        Pay
      </Btn>
    ) : null;
  if (!pending.approved)
    return (
      <Badge tone="warn">{money(pending.amountUsd)} waits in Needs you</Badge>
    );
  return (
    <>
      <Badge tone={pending.error ? "danger" : "info"}>
        {pending.error ? "Not sent" : "To pay"}: {money(pending.amountUsd)}
      </Badge>
      {hub.can.connect && (
        <>
          {pending.destination && (
            <Btn
              size="xs"
              aria-label={`Send the payout to ${name} again`}
              action={() => marketingApi.retryPayout(hub.id, id)}
            >
              Try again
            </Btn>
          )}
          <Btn
            size="xs"
            aria-label={`Mark ${name} as paid`}
            onClick={() => setMarking(true)}
          >
            Mark as paid
          </Btn>
        </>
      )}
      {pending.error && <Problem>{pending.error}</Problem>}
      {marking && (
        <FormDialog
          title={`Mark ${name} as paid`}
          action="I paid it"
          onDo={() => marketingApi.markPaid(hub.id, id)}
          onClose={() => setMarking(false)}
        >
          <Help>
            Only when {money(pending.amountUsd)} was sent to {name} in another
            way. HQ sends nothing, and {name} sees on their page that it was
            paid.
          </Help>
        </FormDialog>
      )}
    </>
  );
}
