/**
 * Lets agents build and run workflows AND directly call GitHub or any other stored
 * company connection in Apps through HQ's encrypted Vault — without ever exposing
 * raw tokens or secrets in prompts, logs, or client devices.
 */
export function workflowAgentTools({ engine, lists, connections, registry }) {
  const tool = (
    name,
    description,
    properties,
    required,
    run,
    category = "workflows",
  ) => ({
    name,
    category,
    alwaysLoaded: false,
    description,
    inputSchema: { type: "object", properties, required },
    run,
  });
  const text = { type: "string" };
  const object = { type: "object" };

  return [
    tool(
      "list_connected_apps",
      "List every company connection stored in Bolster HQ Apps (GitHub, HubSpot, custom HTTP APIs, etc.) and the actions agents can run on them through the encrypted Vault.",
      {},
      [],
      async () => {
        const allConnections = (await connections.list()).map(
          ({ id, connectorId, name, config }) => ({
            id,
            connectorId,
            name,
            config,
          }),
        );
        const connectors = registry.describe().map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          actions: c.actions,
        }));
        return {
          connections: allConnections,
          connectors,
        };
      },
      "connections",
    ),
    tool(
      "run_connected_app_action",
      "Execute an action on any stored company connection in Bolster HQ Apps (for example GitHub create_issue / add_comment / close_issue, HubSpot actions, or HTTP requests) using the Vault secret server-side.",
      {
        connectorId: {
          type: "string",
          description: "Connector id such as 'github', 'hubspot', or 'http'",
        },
        connectionId: {
          type: "string",
          description:
            "Optional connection id from list_connected_apps (defaults to the first working connection for connectorId)",
        },
        action: {
          type: "string",
          description:
            "Action id from list_connected_apps (e.g. 'create_issue')",
        },
        input: {
          type: "object",
          description:
            "Action input fields matching the connector action schema",
        },
      },
      ["connectorId", "action"],
      async (args, userId) => {
        const connector = registry.get(String(args.connectorId || ""));
        const actionDef = connector.actions.find((a) => a.id === args.action);
        if (!actionDef) {
          throw new Error(
            `Unknown action '${args.action}' on ${connector.name}. Available: ${connector.actions.map((a) => a.id).join(", ")}`,
          );
        }
        const all = await connections.list();
        const connection = args.connectionId
          ? await connections.get(args.connectionId)
          : all.find((c) => c.connectorId === connector.id);
        if (!connection) {
          throw new Error(
            `${connector.name} is not connected in Bolster HQ Apps yet.`,
          );
        }
        const request = connections.requester(connection, userId || "agent");
        const result = await actionDef.run({
          input: args.input ?? {},
          config: connection.config ?? {},
          request,
        });
        return {
          connectionId: connection.id,
          connectionName: connection.name,
          action: actionDef.id,
          result,
        };
      },
      "connections",
    ),
    tool(
      "github_connection_api",
      "Call GitHub's REST API (/repos/..., /issues, /pulls, /search/...) using Bolster HQ's stored company GitHub connection from the Vault. Direct PR merging is blocked so a person merges in HQ.",
      {
        method: {
          type: "string",
          enum: ["GET", "POST", "PATCH", "DELETE"],
          description: "HTTP method (defaults to GET)",
        },
        path: {
          type: "string",
          description:
            "GitHub API path starting with '/' (e.g. '/repos/TryBolster-ai/berd/pulls?state=open')",
        },
        body: {
          type: "object",
          description: "Optional JSON body for POST or PATCH requests",
        },
        connectionId: {
          type: "string",
          description:
            "Optional GitHub connection id (defaults to the company GitHub connection)",
        },
      },
      ["path"],
      async (args, userId) => {
        const method = String(args.method || "GET").toUpperCase();
        const apiPath = String(args.path || "").trim();
        if (!apiPath.startsWith("/") || apiPath.startsWith("//")) {
          throw new Error(
            "GitHub API path must start with '/' (e.g. '/user/repos')",
          );
        }
        if (/\/pulls\/\d+\/merge\b/i.test(apiPath)) {
          throw new Error(
            "Agents cannot merge pull requests directly — open or update the PR and let a person merge in Bolster HQ.",
          );
        }
        if (!["GET", "POST", "PATCH", "DELETE"].includes(method)) {
          throw new Error(`Unsupported GitHub method: ${method}`);
        }
        const all = await connections.list();
        const connection = args.connectionId
          ? await connections.get(args.connectionId)
          : all.find((c) => c.connectorId === "github");
        if (!connection || connection.connectorId !== "github") {
          throw new Error(
            "GitHub is not connected in Bolster HQ Apps yet. Connect it once under Apps -> GitHub.",
          );
        }
        const request = connections.requester(connection, userId || "agent");
        const data = await request({
          method,
          url: `https://api.github.com${apiPath}`,
          headers: {
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "User-Agent": "bolster-hq",
          },
          ...(args.body !== undefined ? { body: args.body } : {}),
        });
        return { connectionId: connection.id, data };
      },
      "connections",
    ),
    tool(
      "describe_workflow_tools",
      "Everything a workflow can use: connectors with their triggers and actions, connections, lists and existing workflows. Call this before save_workflow.",
      {},
      [],
      async (_, userId) => ({
        connectors: registry.describe(),
        connections: (await connections.list()).map(
          ({ id, connectorId, name }) => ({ id, connectorId, name }),
        ),
        lists: await lists.forUser(userId),
        workflows: await engine.list(userId),
        guide:
          "definition = { trigger: { connectorId, connectionId, type, config, when }, steps: [{ id, connectorId, connectionId, action, input, when, onError }] }. Use {{trigger.key}} and {{steps.stepId.key}} in any input. when = [{ left, op, right }]. onError is stop or continue.",
      }),
    ),
    tool(
      "save_workflow",
      "Create a workflow, or replace one by passing its id. Returns what to fix when something is wrong.",
      {
        id: text,
        name: text,
        channelId: text,
        enabled: { type: "boolean" },
        definition: object,
      },
      ["name", "channelId", "definition"],
      async (args, userId) => ({ workflow: await engine.save(userId, args) }),
    ),
    tool(
      "list_workflow_runs",
      "Recent runs of a workflow, with each step's result or error.",
      { workflowId: text },
      ["workflowId"],
      async (args, userId) => ({
        runs: await engine.runs(userId, args.workflowId),
      }),
    ),
    tool(
      "create_list",
      "Create a list in a channel, such as a tracker. fields = [{ key, label, type: text|textarea|select|email|url, options, required }].",
      { name: text, channelId: text, fields: { type: "array", items: object } },
      ["name", "channelId", "fields"],
      async (args, userId) => ({ list: await lists.createList(userId, args) }),
    ),
    tool(
      "read_list",
      "Read a list's items.",
      { listId: text },
      ["listId"],
      async (args, userId) => ({
        items: await lists.items(userId, args.listId),
      }),
    ),
    tool(
      "save_list_item",
      "Add an item to a list, or change one by passing itemId.",
      { listId: text, itemId: text, values: object },
      ["values"],
      async (args, userId) => ({
        item: args.itemId
          ? await lists.updateItem(userId, args.itemId, args.values)
          : await lists.createItem(userId, args.listId, args.values),
      }),
    ),
  ];
}
