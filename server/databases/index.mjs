import { createDatabaseAgentTools } from "./agentTools.mjs";
import { createDatabaseRoutes } from "./routes.mjs";
import { createDatabaseStore, ensureDatabasesSchema } from "./store.mjs";

export function createDatabases({ adapter, vault, readBody }) {
  const store = createDatabaseStore(adapter);
  const handleRoute = createDatabaseRoutes({ store, vault, readBody });
  const agentTools = createDatabaseAgentTools({ store, vault });
  return {
    store,
    agentTools,
    ensureSchema: () => ensureDatabasesSchema(adapter),
    handleRoute,
  };
}
