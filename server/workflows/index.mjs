import { createAccess } from "./access.mjs";
import { workflowAgentTools } from "./agentTools.mjs";
import { workflowApps } from "./apps.mjs";
import { createConnections } from "./connections.mjs";
import { createConnectorRegistry } from "./connectors/index.mjs";
import { createEngine } from "./engine.mjs";
import { createLists } from "./lists.mjs";

const TICK_MS = 30_000;

/**
 * Workflow automation for Bolster HQ. The server uses only what this returns.
 *
 * `askAgent({ agentId, prompt, userId })`, `broadcast(event, data, canSee)` and
 * `appsChanged()`, for a tool that stops or starts to work, are passed in, so nothing in
 * this folder depends on the rest of the server. Nor does it know who else wants to hear
 * what connected tools send: `received(event)` gets each event besides the workflows.
 */
export function createWorkflows({
  db,
  vault,
  askAgent,
  broadcast,
  appsChanged,
  received = async () => {},
}) {
  const access = createAccess(db);
  const services = {};
  const engine = createEngine({
    db,
    access,
    broadcast,
    getServices: () => services,
  });
  const lists = createLists({ db, access, broadcast, emit: engine.emit });
  const registry = createConnectorRegistry({
    db,
    lists,
    access,
    askAgent,
    broadcast,
  });
  const connections = createConnections({
    db,
    vault,
    registry,
    onChange: appsChanged,
  });
  Object.assign(services, { registry, connections });

  const workflows = { engine, lists, connections, registry };
  let timer = null;
  return {
    ...workflows,
    received,
    agentTools: workflowAgentTools(workflows),
    apps: workflowApps({ registry, connections }),
    /** Only what people post starts a workflow; a workflow's own posts do not. */
    messagePosted(channelId, message) {
      engine.emit({
        connectorId: "hq",
        type: "message.posted",
        // A message sent again, after its answer got lost, starts nothing twice.
        deliveryId: message.id,
        channelId,
        data: {
          channelId,
          messageId: message.id,
          text: String(message.text ?? ""),
          author: String(message.author ?? ""),
        },
      });
    },
    async start() {
      timer = setInterval(() => {
        engine.tick().catch((err) => console.error("[workflows]", err.message));
      }, TICK_MS);
      timer.unref?.();
      await engine.markInterrupted();
    },
    stop: () => clearInterval(timer),
  };
}
