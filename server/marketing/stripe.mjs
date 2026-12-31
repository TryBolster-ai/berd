import crypto from "node:crypto";
import { sha256Normalized } from "./capi.mjs";

/**
 * Stripe Webhook Attribution (`invoice.paid` / `checkout.session.completed`)
 * and Stripe Connect Automated Transfers (executed after human `Needs you` approval).
 */

/**
 * Verifies Stripe's `Stripe-Signature: t=...,v1=...` header with HMAC-SHA256
 * and constant-time equality plus a 5-minute replay tolerance window.
 */
export function verifyStripeWebhookSignature({
  rawBody,
  signatureHeader,
  secret,
  toleranceSec = 300,
  signedOnly = false,
}) {
  /* Without a secret nobody can tell who sent it. Everyone can reach this address, and
     what comes in counts as revenue that partners are paid for. */
  if (!secret && signedOnly)
    return { ok: false, error: "Stripe's signing secret is not set up in HQ" };
  if (!secret) return { ok: true, mode: "unsigned_sandbox" };
  if (!signatureHeader || typeof signatureHeader !== "string") {
    return { ok: false, error: "Missing Stripe-Signature header" };
  }

  const parts = Object.fromEntries(
    signatureHeader
      .split(",")
      .map((kv) => kv.trim().split("="))
      .filter((pair) => pair.length === 2),
  );
  const timestamp = Number(parts.t || 0);
  const v1 = parts.v1 || "";
  if (!timestamp || !v1) {
    return { ok: false, error: "Malformed Stripe-Signature header" };
  }
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - timestamp);
  if (ageSec > toleranceSec) {
    return { ok: false, error: "Stripe webhook timestamp outside tolerance" };
  }

  const signedPayload = `${timestamp}.${typeof rawBody === "string" ? rawBody : rawBody.toString("utf8")}`;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(signedPayload)
    .digest("hex");

  const a = Buffer.from(v1, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: "Invalid Stripe webhook signature" };
  }
  return { ok: true, mode: "verified" };
}

/**
 * Extracts conversion revenue + attribution metadata from a Stripe `invoice.paid`
 * or `checkout.session.completed` event payload.
 */
export function parseStripeAttributionEvent(stripeEvent) {
  const type = String(stripeEvent?.type || "");
  if (
    type !== "invoice.paid" &&
    type !== "checkout.session.completed" &&
    type !== "charge.succeeded"
  ) {
    return null;
  }

  const obj = stripeEvent?.data?.object || {};
  const meta = {
    ...(obj.subscription_details?.metadata || {}),
    ...(obj.lines?.data?.[0]?.metadata || {}),
    ...(obj.metadata || {}),
  };

  const amountCents = Number(
    obj.amount_paid ?? obj.amount_total ?? obj.amount ?? 0,
  );
  const revenueUsd = Number((amountCents / 100).toFixed(2));
  const email = String(
    obj.customer_email ||
      obj.customer_details?.email ||
      obj.receipt_email ||
      "",
  );

  return {
    stripeEventId: String(stripeEvent.id || `evt_${Date.now().toString(36)}`),
    stripeType: type,
    hubId: String(meta.hub_id || meta.marketing_hub_id || ""),
    eventType: "purchase",
    revenueUsd,
    currency: String(obj.currency || "usd").toUpperCase(),
    orderId: String(obj.id || stripeEvent.id || ""),
    emailHash: sha256Normalized(email),
    refCode: String(meta.ref_code || meta.ref || meta.via || ""),
    utmSource: String(meta.utm_source || ""),
    utmCampaign: String(meta.utm_campaign || ""),
    utmContent: String(meta.utm_content || ""),
    clickId: String(
      meta.fbclid ||
        meta.gclid ||
        meta.ttclid ||
        meta.msclkid ||
        meta.click_id ||
        "",
    ),
    clickSource: String(
      meta.click_source ||
        (meta.fbclid
          ? "meta"
          : meta.gclid
            ? "google"
            : meta.ttclid
              ? "tiktok"
              : meta.msclkid
                ? "bing"
                : meta.utm_source || ""),
    ),
    recurring: type === "invoice.paid",
  };
}

/**
 * Executes a Stripe Connect payout transfer (`POST /v1/transfers`) ONLY after
 * a human has approved the financial escalation in Org Chart `Needs you`.
 */
export async function executeStripeConnectPayout({
  hub,
  partner,
  amountUsd,
  escalationId,
  vault,
}) {
  const amountCents = Math.round(Number(amountUsd || 0) * 100);
  if (amountCents <= 0) {
    return { ok: false, error: "Payout amount must be greater than $0" };
  }

  let stripeKey = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (!stripeKey && vault?.getSecret) {
    try {
      const rec = await vault.getSecret(`vault://marketing/${hub.id}/stripe`);
      stripeKey = String(rec?.secret || rec?.value || "").trim();
    } catch {
      stripeKey = "";
    }
  }

  const destination = String(partner.stripeConnectAccountId || "").trim();
  const canCallLive =
    Boolean(stripeKey) &&
    /^sk_(live|test)_/i.test(stripeKey) &&
    /^acct_/i.test(destination) &&
    process.env.ENABLE_LIVE_STRIPE_PAYOUTS === "1";

  const idempotencyKey = `bolster_payout_${escalationId || `${hub.id}_${partner.id}_${Date.now()}`}`;

  if (!canCallLive) {
    return {
      ok: true,
      mode: "sandbox",
      transferId: `tr_sim_${crypto.randomBytes(6).toString("hex")}`,
      destination: destination || "acct_connect_pending",
      amountUsd: Number((amountCents / 100).toFixed(2)),
      idempotencyKey,
      at: new Date().toISOString(),
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const body = new URLSearchParams({
      amount: String(amountCents),
      currency: "usd",
      destination,
      transfer_group: `hub_${hub.id}`,
      description: `${hub.name} affiliate payout to ${partner.name}`,
      "metadata[hub_id]": hub.id,
      "metadata[partner_id]": partner.id,
      "metadata[escalation_id]": String(escalationId || ""),
    });
    const res = await fetch("https://api.stripe.com/v1/transfers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": idempotencyKey,
      },
      body: body.toString(),
      signal: controller.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        mode: "live",
        error:
          json.error?.message || `Stripe transfer failed (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      mode: "live",
      transferId: String(json.id),
      destination,
      amountUsd: Number((amountCents / 100).toFixed(2)),
      idempotencyKey,
      at: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      mode: "live",
      error:
        err instanceof Error ? err.message : "Stripe transfer request failed",
    };
  } finally {
    clearTimeout(timer);
  }
}
