import { createSocialAgentTools } from "./agentTools.mjs";
import { createSocialRoutes } from "./routes.mjs";
import { createSocialStore, ensureSocialSchema } from "./store.mjs";

export function createSocial({
  adapter,
  readBody,
  orgGovernance,
  broadcast,
}) {
  const store = createSocialStore(adapter);
  const handleRoute = createSocialRoutes({
    adapter,
    store,
    readBody,
    orgGovernance,
    broadcast,
  });
  const agentTools = createSocialAgentTools({ store, broadcast });

  return {
    store,
    agentTools,
    ensureSchema: () => ensureSocialSchema(adapter),
    handleRoute,
  };
}
