import { STRIPE_API } from "../workflows/connectors/stripe.mjs";
import { toStripe } from "../workflows/connectors/money.mjs";
import { MarketingError } from "./errors.mjs";
import { newId } from "./ids.mjs";

/**
 * Paying partners what somebody approved.
 *
 * HQ sends the money only where an admin turned that on for the hub. Otherwise somebody
 * pays as the company always does, and notes it here. It used to send nothing and mark the
 * partner as paid, unless a setting on the server that no screen mentioned was on.
 *
 * `pendingPayout` of a partner goes from asked to approved to gone. When Stripe refuses, it
 * stays approved with the reason, for somebody to try again or pay in another way.
 */
export function createPayouts({ store, connections, broadcast }) {
  const change = async (hubId, partnerId, patchOf) => {
    await store.change(hubId, (hub) => ({
      partners: hub.partners.map((p) =>
        p.id === partnerId ? { ...p, ...patchOf(p) } : p,
      ),
    }));
    broadcast("marketing_changed", { hubId });
  };
  const note = (hubId, partnerId, patch) =>
    change(hubId, partnerId, (p) =>
      p.pendingPayout
        ? { pendingPayout: { ...p.pendingPayout, ...patch } }
        : {},
    );
  const finish = (hubId, partnerId, receipt) =>
    change(hubId, partnerId, (p) => ({
      pendingPayout: null,
      payouts: [
        {
          id: newId("pay"),
          amountUsd: p.pendingPayout.amountUsd,
          at: new Date().toISOString(),
          ...receipt,
        },
        ...p.payouts,
      ],
    }));

  /** Sends it, and never twice: Stripe gives the same answer again for the same key. Only
      after a clear no does the next try get a new one, because Stripe would repeat that no
      for a day. After an answer that never came nobody knows, and the key stays. */
  const send = async (hub, partner, actorId) => {
    const {
      amountUsd,
      destination,
      escalationId,
      refusals = 0,
    } = partner.pendingPayout;
    const connection = await connections.get(
      hub.commissionConfig.stripeConnectionId,
    );
    const request = connections.requester(connection, actorId);
    try {
      const transfer = await request({
        method: "POST",
        url: `${STRIPE_API}/transfers`,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Idempotency-Key": `${escalationId}-${refusals}`,
        },
        body: new URLSearchParams({
          amount: String(toStripe(amountUsd, hub.currency)),
          currency: hub.currency.toLowerCase(),
          destination,
          description: `Commission for ${partner.name}`,
        }).toString(),
      });
      await finish(hub.id, partner.id, {
        by: "stripe",
        transferId: transfer.id,
        destination,
      });
      return { done: `Sent to ${partner.name}` };
    } catch (err) {
      const isNo = err.answered >= 400 && err.answered < 500;
      const error = err.statusCode
        ? err.message
        : "Stripe could not be reached. Try again: it is never paid twice.";
      await note(hub.id, partner.id, {
        error,
        refusals: isNo ? refusals + 1 : refusals,
      });
      throw new MarketingError(`${partner.name} was not paid. ${error}`);
    }
  };

  const paysFromHq = ({ commissionConfig: c }) =>
    Boolean(c.payFromHq && c.stripeConnectionId);

  const pendingOf = async (hubId, partnerId) => {
    const hub = await store.get(hubId);
    const partner = hub.partners.find((p) => p.id === partnerId);
    if (!partner) throw new MarketingError("Partner not found", 404);
    if (!partner.pendingPayout?.approved)
      throw new MarketingError("Nobody approved a payout to them", 409);
    return { hub, partner };
  };

  return {
    note,
    /** How this partner would be paid, in words for whoever approves it. */
    async how(hub, { name, stripeConnectAccountId: destination }) {
      if (!paysFromHq(hub))
        return {
          destination: "",
          text: "HQ sends no money. After you approve, somebody pays it and marks it as paid in Marketing.",
        };
      if (!destination)
        throw new MarketingError(
          `Enter the Stripe account of ${name} first, or turn off paying from HQ`,
        );
      return {
        destination,
        text: `When you approve, HQ sends it with Stripe to ${destination}.`,
      };
    },

    /** Holds the place, so that nobody asks twice. */
    begin: (hubId, partnerId, { amountUsd, destination }) =>
      change(hubId, partnerId, (p) => {
        if (p.pendingPayout)
          throw new MarketingError(
            "A payout to them is already on its way",
            409,
          );
        return { pendingPayout: { amountUsd, destination, approved: false } };
      }),
    cancel: (hubId, partnerId) =>
      change(hubId, partnerId, () => ({ pendingPayout: null })),

    async approved(hub, partner, actorId) {
      await note(hub.id, partner.id, { approved: true });
      if (partner.pendingPayout.destination) return send(hub, partner, actorId);
      return { done: `Pay ${partner.name}, then mark it as paid in Marketing` };
    },

    async tryAgain(hubId, partnerId, actorId) {
      const { hub, partner } = await pendingOf(hubId, partnerId);
      if (!partner.pendingPayout.destination)
        throw new MarketingError("This one is not paid from HQ");
      return send(hub, partner, actorId);
    },

    /** Somebody paid it in another way. */
    async markPaid(hubId, partnerId, actorId) {
      await pendingOf(hubId, partnerId);
      await finish(hubId, partnerId, { by: "outside", markedBy: actorId });
    },
  };
}
