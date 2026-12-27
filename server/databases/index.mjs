import { createDatabaseRoutes } from "./routes.mjs";
import { createDatabaseStore, ensureDatabasesSchema } from "./store.mjs";

export function createDatabases({ adapter, vault, readBody }) {
  const store = createDatabaseStore(adapter);
  const handleRoute = createDatabaseRoutes({ store, vault, readBody });
  return {
    store,
    ensureSchema: () => ensureDatabasesSchema(adapter),
    handleRoute,
  };
}
