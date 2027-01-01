import { createAccounts } from "./accounts.mjs";
import { createAgentTools } from "./agentTools.mjs";
import { createApprovals } from "./approvals.mjs";
import { createEvents } from "./events.mjs";
import { createMedia } from "./media.mjs";
import { createNumbers } from "./numbers.mjs";
import { createPayments } from "./payments.mjs";
import { createPayouts } from "./payouts.mjs";
import { createPublicRoutes } from "./publicRoutes.mjs";
import { createRoutes } from "./routes/index.mjs";
import { createScheduler } from "./scheduler.mjs";
import { createStore } from "./store.mjs";

/**
 * Marketing: what ads cost and bring in, making them, and paying partners.
 *
 * It has no keys of its own. Ad accounts and Stripe are connected in Apps, like everything
 * that HQ works with, and a hub only says which of those connections it uses. They used to
 * be typed in here and were lost, while the screens went on showing invented numbers.
 *
 * What comes from the rest of the server is passed in:
 *   connections                    the connections of Apps, and requests with their keys
 *   may(userId, permission)        whether somebody has a permission
 *   complete(request)              an answer of the AI model that HQ is connected to
 *   blobs, withBytes               where files are kept, and reading big ones
 *   orgGovernance                  "Needs you", where people agree to what costs money
 */
export function createMarketing({
  adapter: db,
  connections,
  may,
  complete,
  blobs,
  withBytes,
  readBody,
  orgGovernance,
  broadcast,
}) {
  const store = createStore(db);
  const accounts = createAccounts({ db, store, connections, broadcast });
  const payments = createPayments({
    db,
    store,
    broadcast,
    tellPurchase: accounts.tellPurchase,
  });
  const numbers = createNumbers({ db, payments });
  const payouts = createPayouts({ store, connections, broadcast });
  const services = {
    db,
    store,
    accounts,
    payments,
    numbers,
    payouts,
    connections,
    may,
    complete,
    readBody,
    broadcast,
    orgGovernance,
    events: createEvents(db),
    media: createMedia({ blobs, withBytes }),
  };
  services.approvals = createApprovals(services);

  return {
    ensureSchema: store.ensureSchema,
    handleRoute: createRoutes(services),
    handlePublicRoute: createPublicRoutes(services),
    agentTools: createAgentTools(services),
    scheduler: createScheduler(services),
    /** What a connected tool sent. Only payments of Stripe are of interest here. */
    received: payments.received,
  };
}
