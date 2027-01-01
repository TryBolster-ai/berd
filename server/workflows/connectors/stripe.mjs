import crypto from "node:crypto";
import { WorkflowError } from "../errors.mjs";
import { fromStripe } from "./money.mjs";

export const STRIPE_API = "https://api.stripe.com/v1";
const MAX_WEBHOOK_AGE_MS = 5 * 60_000;

/** What the company's website or server wrote on a payment, wherever Stripe puts it. Of a
    subscription it moved to `parent` in 2025, and older accounts still get it in the old
    place. */
const notesOn = (object) => ({
  ...object.subscription_details?.metadata,
  ...object.parent?.subscription_details?.metadata,
  ...object.metadata,
});
const payment = (object, amount, extra) => {
  const currency = String(object.currency ?? "").toUpperCase();
  return {
    id: object.id,
    amount: fromStripe(amount, currency),
    currency,
    email: object.customer_details?.email ?? object.customer_email ?? "",
    customer: object.customer ?? "",
    intent: object.payment_intent ?? "",
    notes: notesOn(object),
    ...extra,
  };
};

/**
 * What one Stripe event means, or null when it is none of HQ's business.
 *
 * Money is counted once. A payment arrives as up to four events: of the checkout, its
 * charge, its payment intent and an invoice. What is bought once counts by its checkout,
 * and a subscription by its invoices, the first one too. HQ used to count the checkout,
 * the charge and the invoice, each in full.
 */
export function readStripeEvent({ type, data }) {
  const object = data?.object ?? {};
  const isCheckout =
    type === "checkout.session.completed" ||
    type === "checkout.session.async_payment_succeeded";
  if (isCheckout && object.mode === "payment")
    return object.payment_status === "paid" && object.amount_total > 0
      ? {
          type: "payment.received",
          data: payment(object, object.amount_total, {
            visitor: object.client_reference_id ?? "",
            recurring: false,
          }),
        }
      : null;
  // Brings no money by itself. It says which visitor the invoices of this customer are.
  if (isCheckout && object.mode === "subscription")
    return {
      type: "subscription.started",
      data: {
        customer: object.customer ?? "",
        visitor: object.client_reference_id ?? "",
        notes: notesOn(object),
      },
    };
  if (type === "invoice.paid" && object.amount_paid > 0)
    return {
      type: "payment.received",
      data: payment(object, object.amount_paid, {
        visitor: "",
        recurring: true,
      }),
    };
  if (type === "charge.refunded") {
    const currency = String(object.currency ?? "").toUpperCase();
    return {
      type: "payment.refunded",
      data: {
        intent: object.payment_intent ?? "",
        invoice: object.invoice ?? "",
        customer: object.customer ?? "",
        amount: fromStripe(object.amount, currency),
        // All that was given back of it so far, not only this time.
        refunded: fromStripe(object.amount_refunded, currency),
        currency,
      },
    };
  }
  return null;
}

/** Stripe, for Marketing, which counts payments and pays partners with it, and for
    workflows that start when a payment comes in. */
export const stripe = {
  id: "stripe",
  name: "Stripe",
  description:
    "Count what your ads and partners bring in, pay partners, and start workflows when a payment comes in.",
  connection: {
    fields: [],
    secret: {
      label: "Restricted key",
      help: "Make one in Stripe under Developers, API keys. It needs to read the balance. To pay partners from HQ it also needs to write transfers.",
      required: true,
      read(typed) {
        if (typed.startsWith("pk_"))
          throw new WorkflowError(
            "That is the publishable key, which can do nothing here. Use a restricted key, which starts with rk_.",
          );
        return typed;
      },
    },
    webhookSecret: {
      label: "Signing secret",
      help: "Stripe shows it after you add the webhook address, which HQ gives you once this is connected. Without it no payments are counted.",
    },
    vault: () => ({ allowedDomains: ["api.stripe.com"], injectMode: "bearer" }),
    webhookHelp:
      "In Stripe, add this as a webhook with the events checkout.session.completed, checkout.session.async_payment_succeeded, invoice.paid and charge.refunded. Then put its signing secret in here.",
  },
  check: (request) => request({ method: "GET", url: `${STRIPE_API}/balance` }),
  triggers: [
    {
      id: "payment.received",
      name: "Payment received",
      config: [],
      outputs: ["id", "amount", "currency", "email"],
    },
  ],
  actions: [],
  webhook: {
    /** Stripe signs with every secret that is valid, two of them while one is replaced.
        Old requests are refused so none can be replayed. */
    verify({ rawBody, headers, secret }) {
      const parts = String(headers["stripe-signature"] ?? "")
        .split(",")
        .map((p) => p.trim().split("="));
      const time = parts.find(([k]) => k === "t")?.[1];
      if (!(Math.abs(Date.now() - Number(time) * 1000) < MAX_WEBHOOK_AGE_MS))
        return false;
      const expected = crypto
        .createHmac("sha256", secret)
        .update(`${time}.${rawBody}`)
        .digest();
      return parts.some(([k, v]) => {
        const given = Buffer.from(k === "v1" ? String(v) : "", "hex");
        return (
          given.length === expected.length &&
          crypto.timingSafeEqual(given, expected)
        );
      });
    },
    parse({ body }) {
      const event = readStripeEvent(body);
      return event
        ? [
            {
              ...event,
              deliveryId: body.id,
              at: new Date((body.created ?? 0) * 1000).toISOString(),
            },
          ]
        : [];
    },
  },
};
