import type {
  Connector,
  HqList,
  InputValues,
  ListField,
  Workflow,
  WorkflowDefinition,
  WorkflowStep,
} from "./types";

export function camelKey(label: string): string {
  const words = label
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(" ");
  const key = words
    .map((w, i) =>
      i === 0
        ? w.toLowerCase()
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
    )
    .join("")
    .slice(0, 40);
  return /^[a-z]/.test(key) ? key : `field${key}`;
}

export function uniqueKey(base: string, taken: string[]): string {
  let key = base;
  for (let n = 2; taken.includes(key); n += 1) key = `${base}${n}`;
  return key;
}

export function blankDefinition(channelId: string): WorkflowDefinition {
  return {
    trigger: {
      connectorId: "hq",
      connectionId: null,
      type: "form.submitted",
      config: {
        button: "New request",
        fields: [
          { key: "request", label: "Request", type: "text", required: true },
        ],
      },
      when: [],
    },
    steps: [
      {
        id: "message",
        connectorId: "hq",
        connectionId: null,
        action: "post_message",
        input: {
          channelId,
          text: "{{trigger.submittedBy}} sent: {{trigger.request}}",
        },
        when: [],
        onError: "stop",
      },
    ],
  };
}

export function newStep(steps: WorkflowStep[], channelId: string) {
  return {
    id: uniqueKey(
      "step",
      steps.map((s) => s.id),
    ),
    connectorId: "hq",
    connectionId: null,
    action: "post_message",
    input: { channelId },
    when: [],
    onError: "stop",
  } satisfies WorkflowStep;
}

/* The values a step can use: everything the trigger gives and every earlier
   step's results. Later steps are left out because they have not run yet. */
export function availableValues(
  definition: WorkflowDefinition,
  stepIndex: number,
  connectors: Connector[],
  lists: HqList[],
): string[] {
  const connector = (id: string) => connectors.find((c) => c.id === id);
  const listKeys = (input: InputValues) =>
    lists.find((l) => l.id === input.listId)?.fields.map((f) => f.key) ?? [];
  // Connectors also describe outputs in words, such as "each field". Those are
  // expanded from the list or form, so only real names are offered here.
  const named = (outputs: string[] = []) =>
    outputs.filter((o) => /^[a-zA-Z]+$/.test(o));

  const { trigger, steps } = definition;
  const formKeys = Array.isArray(trigger.config.fields)
    ? (trigger.config.fields as ListField[]).map((f) => f.key)
    : [];
  const triggerKeys = [
    ...formKeys,
    ...listKeys(trigger.config),
    ...named(
      connector(trigger.connectorId)?.triggers.find(
        (t) => t.id === trigger.type,
      )?.outputs,
    ),
  ];
  return [
    ...triggerKeys.map((k) => `trigger.${k}`),
    ...steps
      .slice(0, stepIndex)
      .flatMap((s) =>
        [
          ...named(
            connector(s.connectorId)?.actions.find((a) => a.id === s.action)
              ?.outputs,
          ),
          ...listKeys(s.input),
        ].map((k) => `steps.${s.id}.${k}`),
      ),
  ];
}

/** One line for the workflow list, such as "Form submitted, then 3 steps". */
export function describeWorkflow(
  workflow: Workflow,
  connectors: Connector[],
): string {
  const { trigger, steps } = workflow.definition;
  const connector = connectors.find((c) => c.id === trigger.connectorId);
  const name =
    connector?.triggers.find((t) => t.id === trigger.type)?.name ??
    trigger.type;
  const count = `${steps.length} step${steps.length === 1 ? "" : "s"}`;
  return `${connector?.name ?? trigger.connectorId}: ${name.toLowerCase()}, then ${count}`;
}
