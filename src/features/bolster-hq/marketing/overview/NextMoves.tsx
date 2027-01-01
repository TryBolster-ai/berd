import { Badge, type BadgeTone, Btn } from "../../ui";
import { marketingApi } from "../api";
import { isHiddenGem, isWornOut, losesMoney } from "../creatives";
import { moneyIn, times } from "../format";
import { QUIET, STRONG, SUNKEN } from "../parts";
import type { MarketingHub, MarketingTabId } from "../types";

interface Move {
  id: string;
  tone: BadgeTone;
  tag: string;
  title: string;
  why: string;
  action: string;
  run: () => unknown;
}

const MOST = 5;

/** What the numbers ask for, each with a button that begins it. Nothing here changes a
    campaign: pausing an ad is done in Channels or in the ad network. */
function movesOf(
  hub: MarketingHub,
  onOpenAd: (id: string) => void,
  onGoTo: (tab: MarketingTabId) => void,
): Move[] {
  const money = moneyIn(hub.currency);
  const anotherHook = (id: string) => async () => {
    const made = await marketingApi.iterate(hub.id, id, "hook_swap");
    if (made) onOpenAd(made.creative.id);
  };
  const moves: Move[] = [];
  for (const a of hub.accounts)
    if (a.syncError)
      moves.push({
        id: a.id,
        tone: "danger",
        tag: "Not reading",
        title: a.name,
        why: a.syncError,
        action: "Look",
        run: () => onGoTo("setup"),
      });
  for (const c of hub.creatives) {
    const title = `${c.code} · ${c.title}`;
    const m = c.metrics;
    if (isHiddenGem(c))
      moves.push({
        id: c.id,
        tone: "info",
        tag: "Hidden gem",
        title,
        why: `${Math.round(m.hookRate)}% stop for it, ${Math.round(m.holdRate)}% of them stay`,
        action: "New hook",
        run: anotherHook(c.id),
      });
    else if (losesMoney(c))
      moves.push({
        id: c.id,
        tone: "danger",
        tag: "Loses money",
        title,
        why: `Cost ${money(m.spendUsd)} and brought in ${times(m.roas, 1)}`,
        action: "Look",
        run: () => onOpenAd(c.id),
      });
    else if (isWornOut(c))
      moves.push({
        id: c.id,
        tone: "warn",
        tag: "Worn out",
        title,
        why: `People saw it ${m.frequency.toFixed(1)} times each`,
        action: "New hook",
        run: anotherHook(c.id),
      });
  }
  if (hub.can.manage)
    for (const p of hub.partners)
      if (p.unpaidCommissionUsd > 0 && !p.pendingPayout)
        moves.push({
          id: p.id,
          tone: "brand",
          tag: "Payout",
          title: p.name,
          why: `${money(p.unpaidCommissionUsd)} not paid yet`,
          action: "Look",
          run: () => onGoTo("partners"),
        });
  return moves;
}

export function NextMoves({
  hub,
  onOpenAd,
  onGoTo,
}: {
  hub: MarketingHub;
  onOpenAd: (id: string) => void;
  onGoTo: (tab: MarketingTabId) => void;
}) {
  const moves = movesOf(hub, onOpenAd, onGoTo);
  return (
    <section
      aria-label="What to do next"
      className="lg:col-span-5 b-card p-4 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium" style={STRONG}>
          What to do next
        </h2>
        {moves.length > MOST && (
          <span className="text-[11px] tabular-nums" style={QUIET}>
            {MOST} of {moves.length}
          </span>
        )}
      </div>
      {moves.length === 0 ? (
        <p
          className="rounded-(--b-radius) p-5 text-center text-xs"
          style={{ ...SUNKEN, ...QUIET }}
        >
          Nothing needs you right now
        </p>
      ) : (
        <ul className="space-y-1.5">
          {moves.slice(0, MOST).map((m) => (
            <li
              key={m.id}
              className="rounded-(--b-radius) px-3 py-2 flex items-center justify-between gap-2"
              style={SUNKEN}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Badge tone={m.tone}>{m.tag}</Badge>
                  <span
                    className="text-xs font-medium truncate"
                    style={STRONG}
                    title={m.title}
                  >
                    {m.title}
                  </span>
                </div>
                <div
                  className="text-[11px] tabular-nums mt-0.5 truncate"
                  style={QUIET}
                  title={m.why}
                >
                  {m.why}
                </div>
              </div>
              <Btn aria-label={`${m.action}: ${m.title}`} action={m.run}>
                {m.action}
              </Btn>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
