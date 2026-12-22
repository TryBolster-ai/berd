export type FieldType = "text" | "textarea" | "select" | "email" | "url";

/** A field in a list or a question in a form. */
export interface ListField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** Kept for workflows to use, and left out of the table and item. */
  hidden?: boolean;
  options?: string[];
}

export interface HqList {
  id: string;
  name: string;
  channelId: string;
  fields: ListField[];
}

export interface ListItem {
  id: string;
  listId: string;
  values: Record<string, string>;
  createdAt: string;
}

/** One setting of a trigger or action, as its connector describes it. */
export interface InputSpec {
  key: string;
  label: string;
  type:
    | "text"
    | "textarea"
    | "select"
    | "channel"
    | "list"
    | "agent"
    | "person"
    | "form"
    | "values";
  required?: boolean;
  options?: string[];
  placeholder?: string;
}

export interface Condition {
  left: string;
  op: "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty";
  right: string;
}

export type InputValues = Record<string, unknown>;

export interface WorkflowTrigger {
  connectorId: string;
  connectionId: string | null;
  type: string;
  config: InputValues;
  when: Condition[];
}

export interface WorkflowStep {
  id: string;
  connectorId: string;
  connectionId: string | null;
  action: string;
  input: InputValues;
  when: Condition[];
  onError: "stop" | "continue";
}

export interface WorkflowDefinition {
  trigger: WorkflowTrigger;
  steps: WorkflowStep[];
}

export interface Workflow {
  id: string;
  name: string;
  channelId: string;
  enabled: boolean;
  definition: WorkflowDefinition;
  ownerId: string;
}

export interface WorkflowRun {
  id: string;
  status: "running" | "done" | "failed" | "interrupted";
  steps: Record<
    string,
    { status: "running" | "done" | "failed" | "skipped"; error?: string }
  >;
  error: string | null;
  startedAt: string;
}

export interface Connection {
  id: string;
  connectorId: string;
  name: string;
  webhookUrl: string;
}

export interface ConnectorTrigger {
  id: string;
  name: string;
  config: InputSpec[];
  outputs: string[];
}

export interface ConnectorAction {
  id: string;
  name: string;
  input: InputSpec[];
  outputs: string[];
}

interface SecretSpec {
  label: string;
  help: string;
  required?: boolean;
}

export interface Connector {
  id: string;
  name: string;
  description: string;
  connection: {
    fields: InputSpec[];
    secret: SecretSpec | null;
    webhookSecret: SecretSpec | null;
    webhookHelp: string;
  } | null;
  triggers: ConnectorTrigger[];
  actions: ConnectorAction[];
}
