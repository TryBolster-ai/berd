import { inSentence } from "./connections.mjs";
import { WorkflowError } from "./errors.mjs";

/**
 * The tools that workflows use, as apps. Product managers use the GitHub ones too.
 * What an app is, is described in server/apps/index.mjs.
 */
export function workflowApps({ registry, connections }) {
  return registry.outside().map((connector) => {
    const { fields, secret, webhookSecret, webhookHelp } = connector.connection;
    /** Only its own, so that asking for GitHub never changes HubSpot. */
    const mine = async (id) => {
      const { connectorId } = await connections.get(id);
      if (connectorId !== connector.id)
        throw new WorkflowError("That connection no longer exists", 404);
      return id;
    };
    return {
      id: connector.id,
      name: connector.name,
      description: connector.description,
      form: {
        fields,
        secret: secret ?? null,
        webhookSecret: webhookSecret ?? null,
      },
      many: true,

      async connections() {
        const all = await connections.list();
        return Promise.all(
          all
            .filter((c) => c.connectorId === connector.id)
            .map(async (connection) => {
              const { id, name, createdAt, createdBy } = connection;
              const path = await connections.webhookPath(connection);
              const problem = connections.isRefused(id)
                ? `${connector.name} no longer accepts its ${inSentence(secret.label)}. Put in a new one.`
                : path === null &&
                  "HQ cannot read its webhook address any more. Connect it again for a new one.";
              return {
                id,
                name,
                createdAt,
                createdBy,
                ...(problem ? { status: "broken", note: problem } : {}),
                addresses: path
                  ? [{ name: "Webhook address", path, help: webhookHelp }]
                  : [],
              };
            }),
        );
      },

      async connect(userId, input) {
        const made = await connections.create(userId, {
          ...input,
          connectorId: connector.id,
        });
        return {
          id: made.connection.id,
          secret: made.webhookSecret,
          secretName: "Webhook secret",
        };
      },
      change: async (userId, id, input) =>
        connections.changeSecrets(userId, await mine(id), input),
      disconnect: async (userId, id) =>
        connections.remove(userId, await mine(id)),
    };
  });
}
