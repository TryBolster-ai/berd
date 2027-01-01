import { addDays } from "./days.mjs";

const parse = (json) => JSON.parse(json || "{}");
const SOURCE = ["utmSource", "utmCampaign", "utmContent", "clickSource"];
const isEmpty = (source) => !source.refCode && !SOURCE.some((k) => source[k]);

/** Where a buyer came from, as the company's own server wrote it on the payment. */
function fromNotes(notes) {
  const clicks = {
    meta: notes.fbclid,
    google: notes.gclid,
    tiktok: notes.ttclid,
    bing: notes.msclkid,
  };
  const click = Object.entries(clicks).find(([, id]) => id);
  return {
    refCode: String(notes.ref_code ?? notes.ref ?? "").toLowerCase(),
    utmSource: notes.utm_source ?? "",
    utmCampaign: notes.utm_campaign ?? "",
    utmContent: notes.utm_content ?? "",
    clickSource: click?.[0] ?? "",
    clickId: click?.[1] ?? "",
  };
}

/**
 * Payments that Stripe told about, and which ad or partner each came from.
 *
 * Only these earn a partner money. The website's tag can say that somebody bought
 * something, but anyone can send that, and it used to be enough to be owed a commission.
 */
export function createPayments({ db, store, broadcast, tellPurchase }) {
  /** What the website's tag noted about a visitor, within the time that counts. */
  const ofVisitor = async (hub, visitor, at) => {
    if (!visitor) return null;
    const since = addDays(
      at.slice(0, 10),
      -hub.commissionConfig.cookieWindowDays,
    );
    const row = await db.queryOne(
      `SELECT * FROM hq_marketing_events
       WHERE hub_id = ? AND session_id = ? AND created_at >= ?
         AND event_type = 'click'
       ORDER BY created_at DESC LIMIT 1`,
      [hub.id, visitor, since],
    );
    return (
      row && {
        refCode: row.ref_code,
        utmSource: row.utm_source,
        utmCampaign: row.utm_campaign,
        utmContent: row.utm_content,
        clickSource: row.click_source,
        clickId: row.click_id,
        clickedAt: row.created_at,
        url: parse(row.payload_json).pageUrl ?? "",
      }
    );
  };
  const ofCustomer = async (hub, customer) => {
    if (!customer) return null;
    const row = await db.queryOne(
      "SELECT source_json FROM hq_marketing_customers WHERE hub_id = ? AND customer = ?",
      [hub.id, customer],
    );
    return row && parse(row.source_json);
  };

  const sourceOf = async (hub, { notes, visitor, customer }, at) => {
    const noted = fromNotes(notes);
    if (!isEmpty(noted)) return noted;
    return (
      (await ofVisitor(hub, visitor, at)) ??
      (await ofCustomer(hub, customer)) ??
      noted
    );
  };

  /** What the partner gets for a payment: their share, of a subscription only for its
      first months. */
  const commissionFor = async (hub, { refCode }, { customer, amount }, at) => {
    const partner = hub.partners.find(
      (p) => p.code === refCode && p.status !== "paused",
    );
    if (!refCode || !partner) return 0;
    const first = customer
      ? await db.queryOne(
          "SELECT MIN(paid_at) AS at FROM hq_marketing_payments WHERE hub_id = ? AND customer = ?",
          [hub.id, customer],
        )
      : null;
    const last = new Date(first?.at ?? at);
    last.setUTCMonth(last.getUTCMonth() + hub.commissionConfig.recurringMonths);
    if (new Date(at) >= last) return 0;
    return Math.round(amount * partner.commissionPct) / 100;
  };

  const save = async (hub, payment, at) => {
    const known = await db.queryOne(
      "SELECT id FROM hq_marketing_payments WHERE hub_id = ? AND id = ?",
      [hub.id, payment.id],
    );
    if (known) return;
    const source = await sourceOf(hub, payment, at);
    const commission = await commissionFor(hub, source, payment, at);
    await db.exec(
      `INSERT INTO hq_marketing_payments
         (hub_id, id, customer, intent, amount, currency, commission, ref_code, source_json, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (hub_id, id) DO NOTHING`,
      [
        hub.id,
        payment.id,
        payment.customer,
        payment.intent,
        payment.amount,
        payment.currency,
        commission,
        source.refCode ?? "",
        JSON.stringify(source),
        at,
      ],
    );
    await tellPurchase(hub, payment, source, at);
  };

  /** A subscription and its first invoice come in any order. An invoice that was first is
      given what the subscription says. */
  const startSubscription = async (hub, started, at) => {
    const source = await sourceOf(hub, { ...started, customer: "" }, at);
    if (isEmpty(source) || !started.customer) return;
    await db.exec(
      `INSERT INTO hq_marketing_customers (hub_id, customer, source_json) VALUES (?, ?, ?)
       ON CONFLICT (hub_id, customer) DO NOTHING`,
      [hub.id, started.customer, JSON.stringify(source)],
    );
    for (const row of await db.queryAll(
      "SELECT * FROM hq_marketing_payments WHERE hub_id = ? AND customer = ?",
      [hub.id, started.customer],
    )) {
      if (!isEmpty(parse(row.source_json))) continue;
      const amount = Number(row.amount);
      const commission = await commissionFor(
        hub,
        source,
        { customer: row.customer, amount },
        row.paid_at,
      );
      await db.exec(
        "UPDATE hq_marketing_payments SET source_json = ?, ref_code = ?, commission = ? WHERE hub_id = ? AND id = ?",
        [
          JSON.stringify(source),
          source.refCode ?? "",
          commission,
          hub.id,
          row.id,
        ],
      );
    }
  };

  /** Stripe does not say which checkout or invoice was given back, only its charge. So it
      is found by the payment intent, the invoice, or the customer and the amount. */
  const refund = async (
    hub,
    { intent, invoice, customer, amount, refunded },
  ) => {
    const row = await db.queryOne(
      `SELECT id FROM hq_marketing_payments WHERE hub_id = ?
         AND ((intent <> '' AND intent = ?) OR id = ?
           OR (customer <> '' AND customer = ? AND intent = '' AND ABS(amount - ?) < 0.005))
       ORDER BY refunded ASC, paid_at DESC LIMIT 1`,
      [hub.id, intent, invoice, customer, amount],
    );
    if (row)
      await db.exec(
        "UPDATE hq_marketing_payments SET refunded = ? WHERE hub_id = ? AND id = ? AND refunded < ?",
        [refunded, hub.id, row.id, refunded],
      );
  };

  const DO = {
    "payment.received": save,
    "subscription.started": startSubscription,
    "payment.refunded": refund,
  };

  return {
    /** An event of a connected Stripe account, for every hub that counts its payments. */
    async received({ connectorId, connectionId, type, data, at }) {
      if (connectorId !== "stripe" || !DO[type]) return;
      for (const hub of await store.all()) {
        if (hub.commissionConfig.stripeConnectionId !== connectionId) continue;
        await DO[type](hub, data, at);
        broadcast("marketing_changed", { hubId: hub.id });
      }
    },

    async between(hubId, from, to) {
      const rows = await db.queryAll(
        "SELECT * FROM hq_marketing_payments WHERE hub_id = ? AND paid_at >= ? AND paid_at < ?",
        [hubId, from, to],
      );
      return rows
        .map((r) => ({
          at: r.paid_at,
          amount: Number(r.amount) - Number(r.refunded),
          currency: r.currency,
          source: parse(r.source_json),
        }))
        .filter((p) => p.amount > 0);
    },

    /** When the first one was made, or null. */
    async first(hubId) {
      const row = await db.queryOne(
        "SELECT MIN(paid_at) AS at FROM hq_marketing_payments WHERE hub_id = ?",
        [hubId],
      );
      return row?.at ?? null;
    },

    /** The last ones, for whoever wants to see that they arrive. */
    async latest(hubId, count) {
      const rows = await db.queryAll(
        "SELECT * FROM hq_marketing_payments WHERE hub_id = ? ORDER BY paid_at DESC LIMIT ?",
        [hubId, count],
      );
      return rows.map((r) => ({
        id: r.id,
        at: r.paid_at,
        amount: Number(r.amount),
        refunded: Number(r.refunded),
        currency: r.currency,
        refCode: r.ref_code,
        source: parse(r.source_json),
      }));
    },

    /**
     * What each partner did and is owed, worked out from the payments every time. It used
     * to be a number that grew with each event, so a refund or an event that came twice
     * stayed in it. After a refund of something that was paid out it can be below zero, and
     * the next payout is smaller.
     */
    async withEarnings(hub) {
      if (hub.sample || !hub.partners.length) return hub.partners;
      const earned = await db.queryAll(
        `SELECT ref_code, COUNT(*) AS conversions, SUM(amount - refunded) AS revenue,
           SUM(CASE WHEN amount > 0 THEN commission * (1 - refunded / amount) ELSE 0 END) AS commission
         FROM hq_marketing_payments WHERE hub_id = ? AND ref_code <> '' AND currency = ?
         GROUP BY ref_code`,
        [hub.id, hub.currency],
      );
      const seen = await db.queryAll(
        `SELECT ref_code, SUM(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END) AS clicks,
           SUM(CASE WHEN event_type IN ('signup', 'lead') THEN 1 ELSE 0 END) AS signups
         FROM hq_marketing_events WHERE hub_id = ? AND ref_code <> '' GROUP BY ref_code`,
        [hub.id],
      );
      const by = (rows) => new Map(rows.map((r) => [r.ref_code, r]));
      const [money, visits] = [by(earned), by(seen)];
      const cents = (n) => Math.round(Number(n ?? 0) * 100) / 100;
      return hub.partners.map((p) => {
        const paid = p.payouts.reduce((sum, one) => sum + one.amountUsd, 0);
        const m = money.get(p.code);
        const v = visits.get(p.code);
        return {
          ...p,
          clicks: Number(v?.clicks ?? 0),
          signups: Number(v?.signups ?? 0),
          conversions: Number(m?.conversions ?? 0),
          revenueUsd: cents(m?.revenue),
          paidCommissionUsd: cents(paid),
          unpaidCommissionUsd: cents(Number(m?.commission ?? 0) - paid),
        };
      });
    },
  };
}
