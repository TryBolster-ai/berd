import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { day, startMarketing } from "./marketingWorld.mjs";

/* Payments that Stripe tells, what the website's tag notes, and paying partners. */

let w;
beforeEach(async () => {
  w = await startMarketing();
});
afterEach(() => w.close());

const checkout = (id, more = {}) => ({
  id,
  mode: "payment",
  payment_status: "paid",
  amount_total: 20_000,
  currency: "usd",
  payment_intent: `pi_${id}`,
  ...more,
});
const invoice = (id, customer, amount_paid = 10_000) => ({
  id,
  customer,
  amount_paid,
  currency: "usd",
});
const visit = (hubId, body) =>
  w.hq.call("POST", "/marketing/collect", {
    raw: JSON.stringify({ hubId, ...body }),
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
  });
const partnerOf = async (id) => (await w.hub(id)).partners[0];
const addPartner = (id, more = {}) =>
  w.ok("POST", `/${id}/partners`, {
    name: "Jake's Show",
    code: "Jake",
    commissionPct: 25,
    ...more,
  });
const transfers = () =>
  w.outside.asked.filter((c) => c.path.endsWith("/transfers"));

test("a payment counts once, for the ad and the partner it came from", async () => {
  const { id } = await w.newHub();
  await addPartner(id);
  const stripe = await w.withStripe(id);
  const sale = checkout("cs_1", {
    metadata: { ref_code: "Jake", utm_source: "facebook" },
  });
  const send = (type, object) => w.stripeSends(stripe, type, object);
  // Linked, but nothing came in yet: not the same as no sales.
  assert.equal((await w.numbers(id)).countedFrom, null);
  // Stripe sends an event again when it is not sure that it arrived, and the same
  // payment also as a charge and a payment intent.
  assert.equal(await send("checkout.session.completed", sale), 202);
  await send("checkout.session.completed", sale);
  await send("charge.succeeded", { id: "ch_1", amount: 20_000 });
  await send("payment_intent.succeeded", { id: "pi_1", amount: 20_000 });
  const { total, platforms, countedFrom, countedSince } = await w.numbers(id);
  assert.equal(countedFrom, "stripe");
  assert.equal(countedSince, day(0));
  assert.equal(total.revenue, 200);
  assert.equal(total.orders, 1);
  assert.equal(platforms.meta.revenue, 200);
  const partner = await partnerOf(id);
  assert.equal(partner.conversions, 1);
  assert.equal(partner.revenueUsd, 200);
  assert.equal(partner.unpaidCommissionUsd, 50);
});

test("what nobody signed, or what somebody else signed, is not counted", async () => {
  const { id } = await w.newHub();
  await addPartner(id);
  const stripe = await w.withStripe(id);
  const sale = checkout("cs_1", { metadata: { ref_code: "jake" } });
  const status = await w.stripeSends(
    stripe,
    "checkout.session.completed",
    sale,
    {
      secret: "whsec_other",
    },
  );
  assert.equal(status, 401);
  const old = await w.hq.call("POST", "/marketing/webhooks/stripe", {
    body: { type: "invoice.paid", data: { object: sale } },
  });
  assert.notEqual(old.status, 200);
  // The website's tag can be used by anyone, so it makes nobody owed money.
  await visit(id, { eventType: "purchase", value: 9000, refCode: "jake" });
  const partner = await partnerOf(id);
  assert.equal(partner.unpaidCommissionUsd, 0);
  assert.equal((await w.numbers(id)).total.revenue, 0);
});

test("a visitor that came by a link is recognised when they pay", async () => {
  const { id } = await w.newHub();
  await addPartner(id);
  const stripe = await w.withStripe(id);
  await visit(id, { eventType: "click", sessionId: "s_1", refCode: "jake" });
  // Looking at other pages is not a click.
  await visit(id, { eventType: "pageview", sessionId: "s_1", refCode: "jake" });
  await w.stripeSends(
    stripe,
    "checkout.session.completed",
    checkout("cs_1", { client_reference_id: "s_1" }),
  );
  await w.stripeSends(
    stripe,
    "checkout.session.completed",
    checkout("cs_2", { client_reference_id: "s_other" }),
  );
  const partner = await partnerOf(id);
  assert.equal(partner.clicks, 1);
  assert.equal(partner.conversions, 1);
});

test("a subscription counts by its invoices, in whatever order they come", async () => {
  const { id } = await w.newHub();
  await addPartner(id);
  const stripe = await w.withStripe(id);
  await w.stripeSends(stripe, "invoice.paid", invoice("in_1", "cus_1"));
  assert.equal((await partnerOf(id)).unpaidCommissionUsd, 0);
  await w.stripeSends(stripe, "checkout.session.completed", {
    id: "cs_1",
    mode: "subscription",
    customer: "cus_1",
    amount_total: 10_000,
    currency: "usd",
    payment_status: "paid",
    metadata: { ref_code: "jake" },
  });
  assert.equal((await partnerOf(id)).unpaidCommissionUsd, 25);
  await w.stripeSends(stripe, "invoice.paid", invoice("in_2", "cus_1"));
  assert.equal((await partnerOf(id)).unpaidCommissionUsd, 50);

  // After the first year the partner has had their share.
  const longAgo = new Date(Date.now() - 400 * 86_400_000).toISOString();
  await w.hq.db.exec(
    "UPDATE hq_marketing_payments SET paid_at = ? WHERE id = 'in_1'",
    [longAgo],
  );
  await w.stripeSends(stripe, "invoice.paid", invoice("in_3", "cus_1"));
  const partner = await partnerOf(id);
  assert.equal(partner.revenueUsd, 300);
  assert.equal(partner.unpaidCommissionUsd, 50);
});

test("what is given back is taken off", async () => {
  const { id } = await w.newHub();
  await addPartner(id);
  const stripe = await w.withStripe(id);
  const meta = { metadata: { ref_code: "jake", utm_source: "google" } };
  await w.stripeSends(
    stripe,
    "checkout.session.completed",
    checkout("cs_1", meta),
  );
  const refund = (amount_refunded) =>
    w.stripeSends(stripe, "charge.refunded", {
      id: "ch_1",
      payment_intent: "pi_cs_1",
      amount: 20_000,
      amount_refunded,
      currency: "usd",
    });
  await refund(5_000);
  assert.equal((await partnerOf(id)).unpaidCommissionUsd, 37.5);
  await refund(20_000);
  // The first one again, late.
  await refund(5_000);
  const partner = await partnerOf(id);
  assert.equal(partner.unpaidCommissionUsd, 0);
  assert.equal((await w.numbers(id)).total.revenue, 0);
});

test("money in another currency is told apart", async () => {
  const { id } = await w.newHub();
  const stripe = await w.withStripe(id);
  const from = { metadata: { utm_source: "google" } };
  await w.stripeSends(
    stripe,
    "checkout.session.completed",
    checkout("cs_1", from),
  );
  await w.stripeSends(
    stripe,
    "checkout.session.completed",
    checkout("cs_2", { ...from, currency: "jpy", amount_total: 5000 }),
  );
  const { total, otherCurrencies } = await w.numbers(id);
  assert.equal(total.revenue, 200);
  assert.deepEqual(otherCurrencies, { JPY: 5000 });
  // A hub without ad accounts can count in another one.
  await w.ok("PATCH", `/${id}`, { commissionConfig: { currency: "JPY" } });
  assert.equal((await w.numbers(id)).total.revenue, 5000);
});

test("without Stripe the sales that the website tells are counted, each once", async () => {
  const { id } = await w.newHub();
  const buy = (orderId) =>
    visit(id, {
      eventType: "purchase",
      value: 80,
      orderId,
      utmSource: "facebook",
      utmCampaign: "spring",
    });
  await buy("1");
  await buy("1");
  await buy("2");
  await visit(id, { eventType: "purchase", value: 70, orderId: "3" });
  await visit(id, {
    eventType: "purchase",
    value: 60,
    orderId: "4",
    utmSource: "newsletter",
  });
  const { total, platforms, countedFrom } = await w.numbers(id);
  assert.equal(countedFrom, "website");
  assert.equal(platforms.meta.revenue, 160);
  // Somebody who came by themselves or from a newsletter is not a sale of the ads.
  assert.equal(total.orders, 2);
  const { events, lastSeenAt } = await w.ok("GET", `/${id}/events`);
  assert.equal(events.length, 4);
  assert.ok(lastSeenAt);
});

test("a payout is approved, paid by hand and noted", async () => {
  const { id } = await w.newHub();
  const { partner } = await addPartner(id);
  const stripe = await w.withStripe(id);
  const path = `/${id}/partners/${partner.id}`;
  assert.match(await w.refused(400, "POST", `${path}/payout`), /owed nothing/);
  const pay = (n) =>
    w.stripeSends(
      stripe,
      "checkout.session.completed",
      checkout(`cs_${n}`, { metadata: { ref_code: "jake" } }),
    );
  await pay(1);
  await w.refused(403, "POST", `${path}/payout`, {}, "ben");
  await w.ok("POST", `${path}/payout`);
  await w.refused(409, "POST", `${path}/payout`);
  const [item] = await w.needsYou();
  assert.match(item.title, /Pay Jake's Show \$50\.00/);
  assert.match(item.meta, /HQ sends no money/);
  await w.refused(409, "POST", `${path}/payout/paid`);

  // More came in after somebody asked. It is for the next time.
  await pay(2);
  assert.equal((await w.decide(item.id)).status, 200);
  assert.equal(transfers().length, 0);
  let now = await partnerOf(id);
  assert.equal(now.pendingPayout.approved, true);
  assert.equal(now.unpaidCommissionUsd, 100);
  await w.ok("POST", `${path}/payout/paid`);
  now = await partnerOf(id);
  assert.equal(now.pendingPayout, null);
  assert.equal(now.paidCommissionUsd, 50);
  assert.equal(now.unpaidCommissionUsd, 50);
  assert.equal(now.payouts[0].by, "outside");

  await w.ok("POST", `${path}/payout`);
  await w.decide((await w.needsYou())[0].id, "deny");
  now = await partnerOf(id);
  assert.deepEqual([now.pendingPayout, now.unpaidCommissionUsd], [null, 50]);
});

test("where it is turned on, HQ sends an approved payout with Stripe, once", async () => {
  const { id } = await w.newHub();
  const { partner } = await addPartner(id);
  const stripe = await w.withStripe(id, { payFromHq: true });
  await w.stripeSends(
    stripe,
    "checkout.session.completed",
    checkout("cs_1", { metadata: { ref_code: "jake" } }),
  );
  const path = `/${id}/partners/${partner.id}`;
  assert.match(
    await w.refused(400, "POST", `${path}/payout`),
    /Enter the Stripe account/,
  );
  await w.ok("PATCH", path, { stripeConnectAccountId: "acct_1" });
  await w.ok("POST", `${path}/payout`);
  // Nobody changes where it goes after it was approved.
  await w.refused(409, "PATCH", path, { stripeConnectAccountId: "acct_2" });
  const [item] = await w.needsYou();
  assert.match(item.meta, /to acct_1/);

  const transfer = "https://api.stripe.com/v1/transfers";
  w.outside.instead[transfer] = () =>
    Response.json(
      { error: { message: "Insufficient funds" } },
      { status: 400 },
    );
  const { body } = await w.decide(item.id);
  assert.match(body.execution.error, /was not paid.*Insufficient funds/);
  let now = await partnerOf(id);
  assert.equal(now.paidCommissionUsd, 0);
  assert.match(now.pendingPayout.error, /Insufficient funds/);

  // No answer: nobody knows whether it was sent, so the same key is used again.
  w.outside.instead[transfer] = () => {
    throw new TypeError("fetch failed");
  };
  await w.refused(400, "POST", `${path}/payout/retry`);
  delete w.outside.instead[transfer];
  await w.refused(403, "POST", `${path}/payout/retry`, {}, "ben");
  await w.ok("POST", `${path}/payout/retry`);
  now = await partnerOf(id);
  assert.equal(now.paidCommissionUsd, 50);
  assert.equal(now.pendingPayout, null);
  assert.equal(now.payouts[0].transferId, "tr_1");
  const keys = transfers().map((c) => c.headers.get("idempotency-key"));
  assert.equal(keys.length, 3);
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[1], keys[2]);
  const sent = new URLSearchParams(transfers()[2].body);
  assert.deepEqual(
    [sent.get("amount"), sent.get("currency"), sent.get("destination")],
    ["5000", "usd", "acct_1"],
  );
  await w.refused(409, "POST", `${path}/payout/retry`);
});

test("Meta is told of payments from its ads only when that is on", async () => {
  const { id } = await w.newHub();
  const { hub } = await w.withMeta(id);
  const stripe = await w.withStripe(id);
  const sale = (n, more) =>
    w.stripeSends(
      stripe,
      "checkout.session.completed",
      checkout(`cs_${n}`, {
        customer_details: { email: " Ana@Example.test " },
        ...more,
      }),
    );
  const told = () =>
    w.outside.asked.filter((c) => c.path.endsWith("/123456789/events"));
  await visit(id, {
    eventType: "click",
    sessionId: "s_1",
    clickSource: "meta",
    clickId: "fbclid-1",
    pageUrl: "https://shop.test/demo?email=ana@example.test",
  });
  await sale(1, { client_reference_id: "s_1" });
  assert.equal(told().length, 0);

  const path = `/${id}/accounts/${hub.accounts[0].id}`;
  await w.refused(403, "PATCH", path, { sendPurchases: true }, "ben");
  await w.refused(400, "PATCH", path, { sendPurchases: true });
  await w.ok("PATCH", path, { sendPurchases: true, pixelId: "123456789" });
  await sale(2, { client_reference_id: "s_1" });
  // Not from an ad of Meta.
  await sale(3, { metadata: { gclid: "g" } });
  assert.equal(told().length, 1);
  const [event] = JSON.parse(told()[0].body).data;
  assert.equal(event.event_id, "cs_2");
  assert.equal(event.event_source_url, "https://shop.test/demo");
  assert.match(event.user_data.fbc, /^fb\.1\.\d{13}\.fbclid-1$/);
  assert.match(event.user_data.em[0], /^[0-9a-f]{64}$/);
  assert.deepEqual(event.custom_data, { value: 200, currency: "USD" });
  assert.doesNotMatch(told()[0].body, /example\.test/i);

  w.outside.instead["https://graph.facebook.com"] = () =>
    Response.json({ error: { message: "No such pixel" } }, { status: 400 });
  assert.equal(await sale(4, { client_reference_id: "s_1" }), 202);
  assert.match((await w.hub(id)).accounts[0].sendError, /No such pixel/);
  // HQ counted it all the same, and keeps no email.
  const rows = await w.hq.db.queryAll("SELECT * FROM hq_marketing_payments");
  assert.equal(rows.length, 4);
  assert.doesNotMatch(JSON.stringify(rows), /example\.test/i);
});
