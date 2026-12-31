import { createMarketingAgentTools } from "./agentTools.mjs";
import { createMediaStorage } from "./mediaStorage.mjs";
import { createAdOAuthManager } from "./oauth.mjs";
import { createMarketingPublicRoutes } from "./publicRoutes.mjs";
import { createMarketingRoutes } from "./routes.mjs";
import { startMarketingScheduler } from "./scheduler.mjs";
import { createMarketingStore, ensureMarketingSchema } from "./store.mjs";
import { executeStripeConnectPayout } from "./stripe.mjs";

export function createMarketing({
  adapter,
  vault,
  readBody,
  orgGovernance,
  broadcast,
  dataDir,
  enableScheduler = false,
  /** Whether Stripe has to sign what it sends. Only off on someone's own computer. */
  signedOnly = false,
}) {
  const store = createMarketingStore(adapter);
  const mediaStorage = createMediaStorage(dataDir);
  const oauth = createAdOAuthManager();

  const handleRoute = createMarketingRoutes({
    adapter,
    store,
    vault,
    oauth,
    readBody,
    orgGovernance,
    broadcast,
    mediaStorage,
  });
  const handlePublicRoute = createMarketingPublicRoutes({
    store,
    vault,
    oauth,
    readBody,
    mediaStorage,
    broadcast,
    signedOnly,
  });
  const agentTools = createMarketingAgentTools({ store, vault });
  const scheduler = enableScheduler
    ? startMarketingScheduler({ adapter, store, orgGovernance, broadcast })
    : null;

  // Automatic Stripe Connect Payout Execution when a human approves in `Needs you`
  if (orgGovernance?.onDecision) {
    orgGovernance.onDecision(async ({ id, status, toolName }) => {
      if (toolName !== "stripe.payout_partner") return null;
      const hit = await store.findPartnerByEscalationId(id);
      if (!hit) return null;
      const { hub, partner } = hit;

      if (status === "denied") {
        const partners = hub.partners.map((p) =>
          p.id === partner.id
            ? { ...p, status: "active", pendingEscalationId: null }
            : p,
        );
        await store.save(hub.id, { partners });
        broadcast?.("marketing_changed", { hubId: hub.id });
        return { payoutStatus: "denied", partnerId: partner.id };
      }

      const amountUsd = Number(partner.unpaidCommissionUsd || 0);
      if (amountUsd <= 0) return null;

      const transfer = await executeStripeConnectPayout({
        hub,
        partner,
        amountUsd,
        escalationId: id,
        vault,
      });
      if (!transfer.ok) {
        return { payoutStatus: "failed", error: transfer.error };
      }

      const receipt = {
        id: transfer.transferId,
        amountUsd: transfer.amountUsd,
        destination: transfer.destination,
        mode: transfer.mode,
        escalationId: id,
        at: transfer.at,
      };
      const partners = hub.partners.map((p) =>
        p.id === partner.id
          ? {
              ...p,
              status: "active",
              pendingEscalationId: null,
              unpaidCommissionUsd: 0,
              paidCommissionUsd: Math.round(
                (p.paidCommissionUsd || 0) + transfer.amountUsd,
              ),
              payouts: [receipt, ...(p.payouts || [])].slice(0, 30),
            }
          : p,
      );
      await store.save(hub.id, { partners });
      broadcast?.("marketing_changed", { hubId: hub.id });
      return { payoutStatus: "paid", transfer: receipt };
    });
  }

  return {
    store,
    mediaStorage,
    oauth,
    agentTools,
    scheduler,
    ensureSchema: () => ensureMarketingSchema(adapter),
    handleRoute,
    handlePublicRoute,
  };
}
