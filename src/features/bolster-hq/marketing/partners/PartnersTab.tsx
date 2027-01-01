import { useState } from "react";
import { Badge, Btn } from "../../ui";
import { count, moneyIn } from "../format";
import {
  copy,
  HEAD_ROW,
  Help,
  QUIET,
  ROW,
  Section,
  STRONG,
  TH,
} from "../parts";
import type { MarketingHub, Partner, PartnerKind } from "../types";
import { publicUrl } from "../useMarketing";
import { PartnerDialog } from "./PartnerDialog";
import { Payout } from "./Payout";

export const KINDS: Record<PartnerKind, string> = {
  affiliate: "Affiliate",
  creator: "Creator",
  referral: "Referral",
  agency: "Agency",
};

export const linkOf = (hub: MarketingHub, { code }: Pick<Partner, "code">) =>
  `https://${hub.domain}/?ref=${code}`;

const CELL = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";

/** People and companies who send buyers, what they are owed, and paying them. */
export function PartnersTab({
  hub,
  onSetup,
}: {
  hub: MarketingHub;
  onSetup: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const money = moneyIn(hub.currency, { exact: true });
  const sum = (of: (p: Partner) => number) =>
    hub.partners.reduce((n, p) => n + of(p), 0);
  const edited = hub.partners.find((p) => p.id === editing);
  const counts = hub.sample || hub.commissionConfig.stripeConnectionId;

  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Partners", value: count(hub.partners.length) },
          {
            label: "Sold through them",
            value: money(sum((p) => p.revenueUsd)),
          },
          {
            label: "Not paid yet",
            value: money(sum((p) => p.unpaidCommissionUsd)),
          },
          { label: "Paid", value: money(sum((p) => p.paidCommissionUsd)) },
        ].map(({ label, value }) => (
          <div key={label} className="b-card p-3.5 space-y-1">
            <div className="text-xs" style={QUIET}>
              {label}
            </div>
            <div className="text-xl font-medium tabular-nums" style={STRONG}>
              {value}
            </div>
          </div>
        ))}
      </div>

      {!counts && hub.partners.length > 0 && (
        <Help>
          Clicks are counted by the website tag. A partner earns only from
          payments in Stripe, which is not linked yet.{" "}
          <button
            type="button"
            onClick={onSetup}
            className="font-medium hover:underline"
            style={{ color: "var(--b-blueprint-400)" }}
          >
            Open Setup
          </button>
        </Help>
      )}

      <Section
        title="Partners"
        actions={
          hub.can.manage && (
            <Btn icon="plus" onClick={() => setAdding(true)}>
              Add a partner
            </Btn>
          )
        }
      >
        {hub.partners.length === 0 ? (
          <p className="text-sm py-4 text-center" style={QUIET}>
            Nobody yet. Each partner gets a link, a page with what they earned,
            and a share of what their buyers pay.
          </p>
        ) : (
          <div className="overflow-x-auto -mx-4">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr style={HEAD_ROW}>
                  <th className={`${TH} text-left pl-4`}>Partner</th>
                  <th className={`${TH} text-right`}>Share</th>
                  <th className={`${TH} text-right`}>Clicks</th>
                  <th className={`${TH} text-right`}>Sign-ups</th>
                  <th className={`${TH} text-right`}>Payments</th>
                  <th className={`${TH} text-right`}>Sold</th>
                  <th className={`${TH} text-right`}>Not paid yet</th>
                  <th className={`${TH} text-right pr-4`}>
                    <span className="sr-only">What you can do</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {hub.partners.map((p) => (
                  <tr key={p.id} style={ROW}>
                    <td className="pl-4 pr-3 py-2.5 min-w-44">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium" style={STRONG}>
                          {p.name}
                        </span>
                        <Badge>{KINDS[p.kind]}</Badge>
                        {p.status === "paused" && (
                          <Badge tone="warn">Paused</Badge>
                        )}
                      </div>
                      <div className="text-[11px]" style={QUIET}>
                        ref={p.code}
                        {p.tier && ` · ${p.tier}`}
                      </div>
                    </td>
                    <td className={CELL}>{p.commissionPct}%</td>
                    <td className={CELL}>{count(p.clicks)}</td>
                    <td className={CELL}>{count(p.signups)}</td>
                    <td className={CELL}>{count(p.conversions)}</td>
                    <td className={CELL}>{money(p.revenueUsd)}</td>
                    <td className={CELL} style={STRONG}>
                      {money(p.unpaidCommissionUsd)}
                    </td>
                    <td className="pl-3 pr-4 py-2.5">
                      <div className="flex flex-wrap justify-end items-center gap-1.5">
                        <Payout hub={hub} partner={p} />
                        {hub.domain && (
                          <Btn
                            size="xs"
                            aria-label={`Copy the link of ${p.name}`}
                            action={() =>
                              copy(
                                linkOf(hub, p),
                                `Copied the link of ${p.name}`,
                              )
                            }
                          >
                            Link
                          </Btn>
                        )}
                        <Btn
                          size="xs"
                          aria-label={`Copy the address of the page of ${p.name}`}
                          title="Shows them what they sold and earned. Whoever has the address can open it."
                          action={() =>
                            copy(
                              publicUrl(
                                `/api/v1/marketing/public/partner/${p.portalToken}`,
                              ),
                              `Copied the address of ${p.name}'s page`,
                            )
                          }
                        >
                          Their page
                        </Btn>
                        {hub.can.manage && (
                          <Btn
                            size="xs"
                            icon="pencil"
                            square
                            aria-label={`Change ${p.name}`}
                            onClick={() => setEditing(p.id)}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {adding && <PartnerDialog hub={hub} onClose={() => setAdding(false)} />}
      {edited && (
        <PartnerDialog
          hub={hub}
          partner={edited}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
