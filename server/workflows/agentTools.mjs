/**
 * Lets agents build and run workflows, so "when a bug is filed, tell sales" can be
 * asked for in chat. Agents act as the person who asked: the same access checks
 * apply, and nothing here can read a connection's secret.
 */
export function workflowAgentTools({ engine, lists, connections, registry }) {
  const tool = (name, description, properties, required, run) => ({
    name,
    category: "workflows",
    alwaysLoaded: false,
    description,
    inputSchema: { type: "object", properties, required },
    run,
  });
  const text = { type: "string" };
  const object = { type: "object" };

  return [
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
