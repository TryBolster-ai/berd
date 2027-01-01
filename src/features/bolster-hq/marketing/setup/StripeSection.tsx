import { useEffect } from "react";
import { openApp, useApps, useConnections, works } from "../../apps/useApps";
import { agoOf } from "../../files/panels/when";
import { Badge, Btn, Choose, Switch } from "../../ui";
import { marketingApi } from "../api";
import { moneyIn } from "../format";
import {
  CopyLine,
  Help,
  Problem,
  QUIET,
  ROW,
  SavedField,
  Section,
  STRONG,
} from "../parts";
import type { HubConfig, MarketingHub } from "../types";
import { useMarketing } from "../useMarketing";

const MOST = 6;

/** Which Stripe account's payments count, and what partners get of them. */
export function StripeSection({ hub }: { hub: MarketingHub }) {
  const loaded = useApps((s) => s.loaded);
  const connections = useConnections("stripe");
  const payments = useMarketing((s) => s.incoming[hub.id]?.payments);
  useEffect(() => {
    void useMarketing.getState().loadIncoming(hub.id);
  }, [hub.id]);

  const { stripeConnectionId: id, payFromHq } = hub.commissionConfig;
  const used = connections.find((c) => c.id === id);
  const save = (patch: Partial<HubConfig>) =>
    void marketingApi.updateHub(hub.id, { commissionConfig: patch });
  const choose = (connectionId: string | null, pay: boolean) =>
    void marketingApi.setStripe(hub.id, { connectionId, payFromHq: pay });

  return (
    <Section
      title="Stripe"
      badge={
        id && loaded ? (
          works(used) ? (
            <Badge tone="success">Counts payments</Badge>
          ) : (
            <Badge tone="danger">Needs attention</Badge>
          )
        ) : null
      }
      actions={
        hub.can.connect && (
          <Btn icon="plug" onClick={() => openApp("stripe")}>
            {connections.length ? "Open in Apps" : "Connect Stripe"}
          </Btn>
        )
      }
    >
      <Help>
        Payments in Stripe are the sales that HQ counts, and the only ones that
        partners earn from. Without Stripe it counts what the website reports.
      </Help>
      {hub.can.connect && connections.length > 0 && (
        <div className="max-w-sm">
          <Choose
            label="Count the payments of"
            placeholder="Choose one, or none are counted"
            clearable
            value={id}
            onChange={(v) => choose(v, Boolean(v) && payFromHq)}
            options={[
              ...(id && !used
                ? [{ value: id, label: "One that is not connected any more" }]
                : []),
              ...connections.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </div>
      )}
      {id && loaded && !works(used) && (
        <Problem>
          {used
            ? (used.note ?? "Stripe does not take its key any more.")
            : "The connection was removed in Apps. Choose another one."}
        </Problem>
      )}
      {id && (
        <>
          <Help>
            For HQ to know who came from an ad, give Stripe the visitor when you
            make the checkout, as client_reference_id. The website gets it with:
          </Help>
          <CopyLine
            text="bolsterPixel.visitor()"
            label="the line for the visitor"
          />
        </>
      )}

      {hub.can.manage && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-lg">
          <SavedField
            label="Share of new partners, in percent"
            type="number"
            min="0"
            max="100"
            value={String(hub.commissionConfig.affiliatePct)}
            onSave={(v) => save({ affiliatePct: Number(v) })}
          />
          <SavedField
            label="Months of a subscription they earn from"
            type="number"
            min="1"
            max="120"
            value={String(hub.commissionConfig.recurringMonths)}
            onSave={(v) => save({ recurringMonths: Number(v) })}
          />
        </div>
      )}
      {hub.can.connect && id && (
        <Switch
          checked={payFromHq}
          onChange={(on) => choose(id, on)}
          label="Pay partners from HQ"
          description="After an admin approved a payout in Needs you, HQ sends it to the partner's Stripe account. Off: somebody pays it and marks it as paid."
        />
      )}

      {id && payments && (
        <div className="space-y-1">
          <h3 className="text-xs font-medium" style={STRONG}>
            Last payments
          </h3>
          {payments.length === 0 ? (
            <Help>
              None yet. HQ hears of them when Stripe has its webhook address,
              which is in Apps under Stripe.
            </Help>
          ) : (
            <ul>
              {payments.slice(0, MOST).map((p) => (
                <li
                  key={p.id}
                  className="py-1.5 flex items-center justify-between gap-3 text-xs tabular-nums"
                  style={ROW}
                >
                  <span style={STRONG}>
                    {moneyIn(p.currency, { exact: true })(p.amount)}
                    {p.refunded > 0 && (
                      <span style={QUIET}>
                        {` (${moneyIn(p.currency, { exact: true })(p.refunded)} given back)`}
                      </span>
                    )}
                  </span>
                  <span style={QUIET}>
                    {p.refCode && `partner ${p.refCode} · `}
                    {agoOf(p.at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}
