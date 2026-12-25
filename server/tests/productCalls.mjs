import assert from "node:assert/strict";

const TABLES = [
  "products",
  "repos",
  "keeps",
  "bugs",
  "changes",
  "messages",
  "lessons",
  "routines",
  "screens",
  "mockups",
  "systems",
  "usage",
  "people",
  "releases",
  "keys",
  "state",
];

/** A server whose products are as on the first day, also when tests share a Postgres. */
export async function beginAgain({ db, server }) {
  for (const table of TABLES) await db.exec(`DELETE FROM pm_${table}`);
  // Its key was locked with another server's, when they share a Postgres.
  for (const table of [
    "wf_connections",
    "ai_model_lists",
    "ai_model_choices",
    "vault_secrets",
  ])
    await db.exec(`DELETE FROM ${table}`);
  await server.products.prepare();
}

/** What people ask of products, as Ana, who is an admin, or as Ben. `hq` gives the server
    of the test that runs. */
export function createProductCalls(hq) {
  const call = async (wanted, method, path, as, body) => {
    const reply = await hq().call(method, `/products${path}`, { as, body });
    assert.equal(reply.status, wanted, JSON.stringify(reply.body));
    return reply.body;
  };
  const ok = (...request) => call(200, ...request);
  return {
    ok,
    /** The words of the refusal. */
    refused: async (...request) => (await call(...request)).error,
    detail: (id, as = "ana") => ok("GET", `/${id}`, as),
    named: async (handle) =>
      (await ok("GET", "", "ana")).products.find((p) => p.handle === handle),
    /** Connects GitHub as an admin does in Apps, and gives the connection's id. */
    async connect() {
      const { body } = await hq().call("POST", "/workflows/connections", {
        as: "ana",
        body: { connectorId: "github", name: "Our GitHub", secret: "t-1" },
      });
      return body.connection.id;
    },
  };
}
