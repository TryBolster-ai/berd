import { createDatabaseAgentTools } from "./agentTools.mjs";
import { createDatabaseRoutes } from "./routes.mjs";
import { createScriptRuns } from "./scriptRuns.mjs";
import { createScriptStore } from "./scripts.mjs";
import { createDatabaseSecrets } from "./secrets.mjs";
import { createDatabaseStore, ensureDatabasesSchema } from "./store.mjs";

export function createDatabases({ adapter, vault, readBody }) {
  const store = createDatabaseStore(adapter);
  const scripts = createScriptStore(adapter);
  const secrets = createDatabaseSecrets(vault);
  const runs = createScriptRuns({ scripts, secrets });
  const handleRoute = createDatabaseRoutes({
    store,
    scripts,
    runs,
    secrets,
    readBody,
  });
  const agentTools = createDatabaseAgentTools({ store, secrets });
  return {
    store,
    agentTools,
    ensureSchema: () => ensureDatabasesSchema(adapter),
    handleRoute,
    /** Before the server ends. */
    stop: () => runs.stop(),
  };
}
