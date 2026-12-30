import { createDatabaseAgentTools } from "./agentTools.mjs";
import { createDatabaseRoutes } from "./routes.mjs";
import { createDatabaseSecrets } from "./secrets.mjs";
import { createDatabaseStore, ensureDatabasesSchema } from "./store.mjs";

export function createDatabases({ adapter, vault, readBody }) {
  const store = createDatabaseStore(adapter);
  const secrets = createDatabaseSecrets(vault);
  const handleRoute = createDatabaseRoutes({ store, secrets, readBody });
  const agentTools = createDatabaseAgentTools({ store, secrets });
  return {
    store,
    agentTools,
    ensureSchema: () => ensureDatabasesSchema(adapter),
    handleRoute,
  };
}
