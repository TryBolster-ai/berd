import { useEffect } from "react";
import { agoOf } from "../../files/panels/when";
import { Badge } from "../../ui";
import { marketingApi } from "../api";
import { moneyIn } from "../format";
import {
  CopyLine,
  Help,
  QUIET,
  ROW,
  SavedField,
  Section,
  STRONG,
} from "../parts";
import { type AdPlatformId, type MarketingHub, PLATFORM_BY_ID } from "../types";
import { publicUrl, useMarketing } from "../useMarketing";

const WHAT: Record<string, string> = {
  click: "Came by a link",
  signup: "Signed up",
  purchase: "Bought",
  conversion: "Bought",
};
const MOST = 6;

/** The tag on the company's website: what to put there, and whether it is heard. */
export function WebsiteSection({ hub }: { hub: MarketingHub }) {
  const incoming = useMarketing((s) => s.incoming[hub.id]);
  useEffect(() => {
    void useMarketing.getState().loadIncoming(hub.id);
  }, [hub.id]);
  const seen = incoming?.lastSeenAt;
  const tag = `<script async src="${publicUrl(`/api/v1/marketing/pixel.js?hub=${encodeURIComponent(hub.id)}`)}"></script>`;

  return (
    <Section
      title="Website"
      badge={
        incoming &&
        (seen ? (
          <Badge tone="success">Heard {agoOf(seen).toLowerCase()}</Badge>
        ) : (
          <Badge>Not heard yet</Badge>
        ))
      }
    >
      <Help>
        Put this on every page. It remembers which ad or partner somebody came
        by.
      </Help>
      <CopyLine text={tag} label="the website tag" />
      <Help>
        When somebody signs up or buys, let the page say so. An order with the
        same number counts once.
      </Help>
      <CopyLine
        text={'bolsterPixel.track("signup")'}
        label="the line for a sign-up"
      />
      <CopyLine
        text={`bolsterPixel.track("purchase", { value: 99, currency: "${hub.currency}", orderId: "1001" })`}
        label="the line for a purchase"
      />
      {hub.can.manage && (
        <div className="max-w-56">
          <SavedField
            label="Days that a click counts"
            type="number"
            min="1"
            max="365"
            value={String(hub.commissionConfig.cookieWindowDays)}
            onSave={(v) =>
              void marketingApi.updateHub(hub.id, {
                commissionConfig: { cookieWindowDays: Number(v) },
              })
            }
          />
        </div>
      )}

      {incoming && incoming.events.length > 0 && (
        <ul aria-label="What the website told last">
          {incoming.events.slice(0, MOST).map((e) => (
            <li
              key={e.id}
              className="py-1.5 flex items-center justify-between gap-3 text-xs"
              style={ROW}
            >
              <span style={STRONG}>
                {WHAT[e.eventType] ?? e.eventType}
                <span style={QUIET}>
                  {e.refCode
                    ? ` from partner ${e.refCode}`
                    : ` ${fromWhere(e.clickSource || e.utmSource)}`}
                </span>
              </span>
              <span className="tabular-nums shrink-0" style={QUIET}>
                {e.revenue > 0 &&
                  `${moneyIn(e.currency, { exact: true })(e.revenue)} · `}
                {agoOf(e.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

const fromWhere = (source: string) =>
  source
    ? `from ${PLATFORM_BY_ID[source as AdPlatformId]?.short ?? source}`
    : "by themselves";
