import { WorkflowError } from "../errors.mjs";
import { github } from "./github.mjs";
import { googleAds } from "./googleAds.mjs";
import { createHqConnector } from "./hq.mjs";
import { http } from "./http.mjs";
import { hubspot } from "./hubspot.mjs";
import { metaAds } from "./metaAds.mjs";
import { stripe } from "./stripe.mjs";

/**
 * Every tool a workflow can use. To add one, write a connector with the same
 * shape and list it here: the engine, editor, agents and settings read their
 * triggers, actions and connection fields from it and name no tool themselves.
 *
 * One without triggers and actions is only an app. Another part of HQ uses its
 * connections, as Marketing does with ad accounts, and workflows never see it.
 */
export function createConnectorRegistry(services) {
  const connectors = new Map(
    [
      createHqConnector(services),
      github,
      hubspot,
      stripe,
      metaAds,
      googleAds,
      http,
    ].map((c) => [c.id, c]),
  );

  const get = (id) => {
    const connector = connectors.get(id);
    if (!connector) throw new WorkflowError(`There is no "${id}" connector`);
    return connector;
  };
  const part = (kind, connectorId, id) => {
    const found = get(connectorId)[kind].find((p) => p.id === id);
    if (!found)
      throw new WorkflowError(
        `${connectorId} has no "${id}". It has: ${get(connectorId)
          [kind].map((p) => p.id)
          .join(", ")}`,
      );
    return found;
  };

  return {
    get,
    trigger: (connectorId, id) => part("triggers", connectorId, id),
    action: (connectorId, id) => part("actions", connectorId, id),
    /** Those that need a connection, which are apps. HQ itself is not one. */
    outside: () => [...connectors.values()].filter((c) => c.connection),
    /** What the editor and agents see: descriptions only, no functions. */
    describe: () =>
      [...connectors.values()]
        .filter((c) => c.triggers.length || c.actions.length)
        .map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          connection: c.connection && {
            fields: c.connection.fields,
            secret: c.connection.secret ?? null,
            webhookSecret: c.connection.webhookSecret ?? null,
            webhookHelp: c.connection.webhookHelp ?? "",
          },
          triggers: c.triggers.map(({ id, name, config, outputs }) => ({
            id,
            name,
            config,
            outputs,
          })),
          actions: c.actions.map(({ id, name, input, outputs }) => ({
            id,
            name,
            input,
            outputs,
          })),
        })),
  };
}
