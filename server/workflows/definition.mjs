import { WorkflowError } from "./errors.mjs";
import { CONDITION_OPS } from "./expressions.mjs";
import { checkFields } from "./lists.mjs";

const STEP_ID = /^[a-z][a-zA-Z0-9]{0,39}$/;

/**
 * Checks a workflow before it is saved and returns only the parts HQ knows. The
 * messages say what to fix, because agents write workflows too and correct
 * themselves from them.
 */
export async function checkDefinition(definition, { registry, connections }) {
  const trigger = definition?.trigger ?? {};
  const steps = definition?.steps;
  const spec = registry.trigger(trigger.connectorId, trigger.type);
  const config = checkInput("The trigger", spec.config, trigger.config);
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > 30)
    throw new WorkflowError("A workflow needs between 1 and 30 steps");

  const seen = new Set();
  const clean = [];
  for (const step of steps) {
    const id = String(step?.id ?? "");
    if (!STEP_ID.test(id) || seen.has(id))
      throw new WorkflowError(
        `"${id}" cannot be a step id. Use a unique camelCase word.`,
      );
    seen.add(id);
    const action = registry.action(step.connectorId, step.action);
    clean.push({
      id,
      connectorId: step.connectorId,
      connectionId: await checkConnection(
        step.connectorId,
        step.connectionId,
        `Step "${id}"`,
        { registry, connections },
      ),
      action: step.action,
      input: checkInput(`Step "${id}"`, action.input, step.input),
      when: checkConditions(step.when),
      onError: step.onError === "continue" ? "continue" : "stop",
    });
  }
  return {
    trigger: {
      connectorId: trigger.connectorId,
      connectionId: await checkConnection(
        trigger.connectorId,
        trigger.connectionId,
        "The trigger",
        { registry, connections },
      ),
      type: trigger.type,
      config,
      when: checkConditions(trigger.when),
    },
    steps: clean,
  };
}

async function checkConnection(connectorId, connectionId, where, services) {
  if (!services.registry.get(connectorId).connection) return null;
  if (!connectionId)
    throw new WorkflowError(`${where} needs a ${connectorId} connection`);
  const connection = await services.connections.get(connectionId);
  if (connection.connectorId !== connectorId)
    throw new WorkflowError(`${where} uses a connection to a different tool`);
  return connection.id;
}

function checkInput(where, fields, input) {
  const out = {};
  for (const field of fields) {
    const value = input?.[field.key];
    const empty =
      value === undefined ||
      value === null ||
      value === "" ||
      (typeof value === "object" && Object.keys(value).length === 0);
    if (empty) {
      if (field.required)
        throw new WorkflowError(
          `${where} needs "${field.key}" (${field.label})`,
        );
      continue;
    }
    if (field.type === "form") out[field.key] = checkFields(value);
    else if (field.type === "values") {
      if (typeof value !== "object" || Array.isArray(value))
        throw new WorkflowError(`${where}: "${field.key}" must be an object`);
      out[field.key] = value;
    } else {
      const text = String(value);
      if (
        field.type === "select" &&
        !text.includes("{{") &&
        !field.options.includes(text)
      )
        throw new WorkflowError(
          `${where}: "${field.key}" must be one of ${field.options.join(", ")}`,
        );
      const problem = field.problem?.(text);
      if (problem) throw new WorkflowError(`${where}: ${problem}`);
      out[field.key] = text;
    }
  }
  return out;
}

function checkConditions(conditions) {
  return (conditions ?? []).map((c) => {
    if (!Object.hasOwn(CONDITION_OPS, c?.op))
      throw new WorkflowError(
        `A condition needs an op: ${Object.keys(CONDITION_OPS).join(", ")}`,
      );
    return {
      left: String(c.left ?? ""),
      op: c.op,
      right: String(c.right ?? ""),
    };
  });
}
