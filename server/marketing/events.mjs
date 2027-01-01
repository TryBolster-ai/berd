import crypto from "node:crypto";

const text = (value, most = 200) => String(value ?? "").slice(0, most);
const SALES = new Set(["purchase", "conversion"]);

/** Without what is behind "?": that can be somebody's email or a code to sign in with. */
const pageOf = (url) => {
  try {
    const { origin, pathname } = new URL(url);
    return text(origin + pathname, 500);
  } catch {
    return "";
  }
};

/**
 * What the tag on the company's website tells: clicks on ads and partner links, people who
 * signed up, and sales. Anyone can send these, so they never make anyone owed money. They
 * say where a payment in Stripe came from, and are the sales themselves only while no
 * Stripe account is linked.
 */
export function createEvents(db) {
  const insert = (hubId, id, event, again = "NOTHING") =>
    db.exec(
      `INSERT INTO hq_marketing_events
         (id, hub_id, event_type, session_id, click_id, click_source, utm_source, utm_campaign, utm_content, ref_code, revenue_usd, currency, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO ${again}`,
      [
        id,
        hubId,
        event.eventType,
        event.sessionId ?? "",
        event.clickId ?? "",
        event.clickSource ?? "",
        event.utmSource ?? "",
        event.utmCampaign ?? "",
        event.utmContent ?? "",
        event.refCode ?? "",
        event.revenue ?? 0,
        event.currency ?? "",
        JSON.stringify({ pageUrl: event.pageUrl ?? "" }),
        new Date().toISOString(),
      ],
    );

  return {
    async record(hub, body) {
      const eventType = text(body.eventType || "pageview", 40).toLowerCase();
      // Somebody who just looks around. Only that the tag works is noted, once.
      if (eventType === "pageview")
        return insert(
          hub.id,
          `${hub.id}:seen`,
          { eventType: "seen" },
          "UPDATE SET created_at = excluded.created_at",
        );
      const revenue = Number(body.revenue ?? body.value ?? body.amount ?? 0);
      const currency = text(body.currency).toUpperCase();
      // An order counts once, also when somebody loads the page that thanks them again.
      const order = text(body.orderId);
      const id = order
        ? crypto
            .createHash("sha256")
            .update(`${hub.id} ${eventType} ${order}`)
            .digest("hex")
            .slice(0, 32)
        : crypto.randomBytes(12).toString("hex");
      return insert(hub.id, `ev-${id}`, {
        eventType,
        sessionId: text(body.sessionId),
        clickId: text(body.clickId, 500),
        clickSource: text(body.clickSource, 40).toLowerCase(),
        utmSource: text(body.utmSource).toLowerCase(),
        utmCampaign: text(body.utmCampaign),
        utmContent: text(body.utmContent),
        refCode: text(body.refCode).trim().toLowerCase(),
        revenue: SALES.has(eventType) && revenue > 0 ? revenue : 0,
        currency: /^[A-Z]{3}$/.test(currency) ? currency : hub.currency,
        pageUrl: pageOf(body.pageUrl),
      });
    },

    /** The last ones and when the tag was last heard, for whoever sets it up. */
    async latest(hubId, count) {
      const rows = await db.queryAll(
        "SELECT * FROM hq_marketing_events WHERE hub_id = ? ORDER BY created_at DESC LIMIT ?",
        [hubId, count + 1],
      );
      return {
        lastSeenAt: rows[0]?.created_at ?? null,
        events: rows
          .filter((r) => r.event_type !== "seen")
          .slice(0, count)
          .map((r) => ({
            id: r.id,
            eventType: r.event_type,
            clickSource: r.click_source,
            utmSource: r.utm_source,
            utmCampaign: r.utm_campaign,
            refCode: r.ref_code,
            revenue: Number(r.revenue_usd),
            currency: r.currency,
            at: r.created_at,
          })),
      };
    },
  };
}
