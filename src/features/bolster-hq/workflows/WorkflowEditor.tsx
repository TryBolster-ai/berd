import { type ReactNode, useRef, useState } from "react";
import { AppNeeds } from "../apps/AppNeeds";
import { ConnectionSelect } from "../apps/ConnectionSelect";
import { bestOf, useApps } from "../apps/useApps";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { availableValues, blankDefinition, newStep } from "./definition";
import { ErrorText, errorMessage, INPUT_CLASS, Labelled } from "./fields";
import { InputFields } from "./InputFields";
import type {
  Condition,
  Workflow,
  WorkflowDefinition,
  WorkflowStep,
} from "./types";
import { useWorkflows, workflowApi } from "./useWorkflows";

const CONDITION_NAMES: Record<Condition["op"], string> = {
  equals: "is",
  not_equals: "is not",
  contains: "contains",
  is_empty: "is empty",
  is_not_empty: "is not empty",
};

/* Builds a workflow as one trigger and an ordered list of steps. The server
   checks it on save and its message is shown here, so the rules live in one
   place for people and agents alike. */
export function WorkflowEditor({
  workflow,
  channelId,
  onClose,
}: {
  workflow: Workflow | null;
  channelId: string;
  onClose: () => void;
}) {
  const connectors = useWorkflows((s) => s.connectors);
  const lists = useWorkflows((s) => s.lists);
  const [name, setName] = useState(workflow?.name ?? "");
  const [definition, setDefinition] = useState<WorkflowDefinition>(
    () => workflow?.definition ?? blankDefinition(channelId),
  );
  const [error, setError] = useState("");
  const lastInput = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  const { trigger, steps } = definition;
  const triggerSpec = connectors
    .find((c) => c.id === trigger.connectorId)
    ?.triggers.find((t) => t.id === trigger.type);
  const setTrigger = (patch: Partial<WorkflowDefinition["trigger"]>) =>
    setDefinition((d) => ({ ...d, trigger: { ...d.trigger, ...patch } }));
  const setStep = (index: number, patch: Partial<WorkflowStep>) =>
    setDefinition((d) => ({
      ...d,
      steps: d.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }));
  const move = (index: number, by: number) =>
    setDefinition((d) => {
      const next = [...d.steps];
      const [step] = next.splice(index, 1);
      next.splice(index + by, 0, step);
      return { ...d, steps: next };
    });

  const save = async () => {
    try {
      await workflowApi.save({ id: workflow?.id, name, channelId, definition });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  /** Puts a value where the cursor last was in this step. */
  const insert = (value: string) => {
    const input = lastInput.current;
    if (!input?.isConnected) return;
    input.setRangeText(
      `{{${value}}}`,
      input.selectionStart ?? input.value.length,
      input.selectionEnd ?? input.value.length,
      "end",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  };

  return (
    <HqDialog
      wide
      title={workflow ? "Edit workflow" : "New workflow"}
      onClose={onClose}
      footer={
        <>
          <div className="mr-auto min-w-0">
            <ErrorText>{error}</ErrorText>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            className="b-btn b-btn-bolster"
          >
            Save
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Labelled label="Name">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>

        <Block title="When">
          <ToolPicker
            kind="triggers"
            connectorId={trigger.connectorId}
            choice={trigger.type}
            connectionId={trigger.connectionId}
            onChange={({ connectorId, choice, connectionId }) =>
              setTrigger({
                connectorId,
                connectionId,
                type: choice,
                ...(choice === trigger.type &&
                connectorId === trigger.connectorId
                  ? {}
                  : { config: {}, when: [] }),
              })
            }
          />
          <InputFields
            specs={triggerSpec?.config ?? []}
            values={trigger.config}
            onChange={(config) => setTrigger({ config })}
          />
          <Conditions
            conditions={trigger.when}
            values={availableValues(definition, 0, connectors, lists)}
            onChange={(when) => setTrigger({ when })}
          />
        </Block>

        {steps.map((step, index) => {
          const action = connectors
            .find((c) => c.id === step.connectorId)
            ?.actions.find((a) => a.id === step.action);
          const values = availableValues(definition, index, connectors, lists);
          return (
            <Block
              key={step.id}
              title={index === 0 ? "Do this" : "Then"}
              note={step.id}
              onFocus={(el) => {
                lastInput.current = el;
              }}
              actions={
                <>
                  <IconButton
                    label="Move up"
                    icon="arrowUp"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  />
                  <IconButton
                    label="Move down"
                    icon="arrowDown"
                    disabled={index === steps.length - 1}
                    onClick={() => move(index, 1)}
                  />
                  <IconButton
                    label="Remove step"
                    icon="trash"
                    disabled={steps.length === 1}
                    onClick={() =>
                      setDefinition((d) => ({
                        ...d,
                        steps: d.steps.filter((_, i) => i !== index),
                      }))
                    }
                  />
                </>
              }
            >
              <ToolPicker
                kind="actions"
                connectorId={step.connectorId}
                choice={step.action}
                connectionId={step.connectionId}
                onChange={({ connectorId, choice, connectionId }) =>
                  setStep(index, {
                    connectorId,
                    connectionId,
                    action: choice,
                    ...(choice === step.action &&
                    connectorId === step.connectorId
                      ? {}
                      : { input: {} }),
                  })
                }
              />
              <InputFields
                specs={action?.input ?? []}
                values={step.input}
                onChange={(input) => setStep(index, { input })}
              />
              <div className="flex flex-wrap gap-1.5">
                {values.map((v) => (
                  <button
                    key={v}
                    type="button"
                    // Keeps the cursor in the field the value goes into.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insert(v)}
                    title={`Insert ${v}`}
                    className="px-2 py-0.5 rounded-(--b-radius-control) text-xs b-hover-btn"
                    style={{
                      border: "1px solid var(--b-line-card)",
                      color: "var(--b-pitch-600)",
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <Conditions
                conditions={step.when}
                values={values}
                onChange={(when) => setStep(index, { when })}
              />
              <label
                className="flex items-center gap-2 text-xs"
                style={{ color: "var(--b-pitch-600)" }}
              >
                <input
                  type="checkbox"
                  checked={step.onError === "continue"}
                  onChange={(e) =>
                    setStep(index, {
                      onError: e.target.checked ? "continue" : "stop",
                    })
                  }
                  style={{ accentColor: "var(--b-check)" }}
                />
                Carry on if this step fails
              </label>
            </Block>
          );
        })}
        <button
          type="button"
          onClick={() =>
            setDefinition((d) => ({
              ...d,
              steps: [...d.steps, newStep(d.steps, channelId)],
            }))
          }
          className="b-btn b-btn-secondary"
        >
          <FaIcon name="plus" className="w-3.5 h-3.5" />
          Add step
        </button>
      </div>
    </HqDialog>
  );
}

function Block({
  title,
  note,
  actions,
  onFocus,
  children,
}: {
  title: string;
  note?: string;
  actions?: ReactNode;
  onFocus?: (el: HTMLInputElement | HTMLTextAreaElement) => void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only notes which field was used last
    <section
      className="p-4 space-y-4 rounded-(--b-radius)"
      style={{ border: "1px solid var(--b-line-card)" }}
      onFocus={(e) => {
        const el = e.target;
        if (
          el instanceof HTMLTextAreaElement ||
          (el instanceof HTMLInputElement && el.type === "text")
        )
          onFocus?.(el);
      }}
    >
      <div className="flex items-center gap-2">
        <h3 className="b-h text-base">{title}</h3>
        {note && (
          <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            {note}
          </span>
        )}
        <div className="ml-auto flex">{actions}</div>
      </div>
      {children}
    </section>
  );
}

function IconButton({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: "arrowUp" | "arrowDown" | "trash";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="b-icon-btn b-hover-btn disabled:opacity-40"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5" />
    </button>
  );
}

/** Chooses a tool, what it does, and which connection to use. A connection that was chosen
    stays in sight whatever became of it, with what to do about it underneath. */
function ToolPicker({
  kind,
  connectorId,
  choice,
  connectionId,
  onChange,
}: {
  kind: "triggers" | "actions";
  connectorId: string;
  choice: string;
  connectionId: string | null;
  onChange: (next: {
    connectorId: string;
    choice: string;
    connectionId: string | null;
  }) => void;
}) {
  // Some apps only start workflows, such as Stripe, and some are for other pages only.
  const connectors = useWorkflows((s) => s.connectors).filter(
    (c) => c[kind].length > 0,
  );
  const apps = useApps((s) => s.apps);
  const connector = connectors.find((c) => c.id === connectorId);
  const connectionsOf = (id: string) =>
    apps.find((a) => a.id === id)?.connections ?? [];
  const connections = connectionsOf(connectorId);
  return (
    <div className="grid sm:grid-cols-2 gap-3">
      <Labelled label="Action">
        <select
          value={`${connectorId}/${choice}`}
          onChange={(e) => {
            const [nextConnector, ...rest] = e.target.value.split("/");
            onChange({
              connectorId: nextConnector,
              choice: rest.join("/"),
              connectionId:
                nextConnector === connectorId
                  ? connectionId
                  : (bestOf(connectionsOf(nextConnector))?.id ?? null),
            });
          }}
          className={INPUT_CLASS}
        >
          {connectors.map((c) => (
            <optgroup key={c.id} label={c.name}>
              {c[kind].map((t) => (
                <option key={t.id} value={`${c.id}/${t.id}`}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Labelled>
      {connector?.connection && (
        <>
          {(connections.length > 0 || connectionId) && (
            <ConnectionSelect
              appId={connectorId}
              label="Connection"
              value={connectionId ?? ""}
              onChange={(id) =>
                onChange({ connectorId, choice, connectionId: id || null })
              }
              mayBeNone
            />
          )}
          <div className="sm:col-span-2 empty:hidden">
            <AppNeeds
              needs={[
                {
                  apps: [connectorId],
                  why: "This part of the workflow uses it.",
                  uses: connectionId
                    ? {
                        ids: [connectionId],
                        instead:
                          "This part of the workflow used it. Choose another connection.",
                      }
                    : undefined,
                },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}

function Conditions({
  conditions,
  values,
  onChange,
}: {
  conditions: Condition[];
  values: string[];
  onChange: (conditions: Condition[]) => void;
}) {
  const set = (index: number, patch: Partial<Condition>) =>
    onChange(conditions.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  return (
    <div className="space-y-2">
      {conditions.map((c, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: conditions have no id
        <div key={index} className="flex flex-wrap items-center gap-2">
          <span className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
            Only if
          </span>
          <select
            value={c.left}
            onChange={(e) => set(index, { left: e.target.value })}
            aria-label="Value"
            className="b-input px-2 py-1.5 text-xs"
          >
            {[...new Set([c.left, ...values.map((v) => `{{${v}}}`)])].map(
              (v) => (
                <option key={v} value={v}>
                  {v.replace(/[{}]/g, "") || "Choose"}
                </option>
              ),
            )}
          </select>
          <select
            value={c.op}
            onChange={(e) =>
              set(index, { op: e.target.value as Condition["op"] })
            }
            aria-label="Comparison"
            className="b-input px-2 py-1.5 text-xs"
          >
            {Object.entries(CONDITION_NAMES).map(([op, label]) => (
              <option key={op} value={op}>
                {label}
              </option>
            ))}
          </select>
          {!c.op.endsWith("empty") && (
            <input
              type="text"
              value={c.right}
              onChange={(e) => set(index, { right: e.target.value })}
              aria-label="Compared with"
              className="b-input px-2 py-1.5 text-xs"
            />
          )}
          <button
            type="button"
            aria-label="Remove condition"
            onClick={() => onChange(conditions.filter((_, i) => i !== index))}
            className="b-icon-btn b-hover-btn"
          >
            <FaIcon name="x" className="w-3 h-3" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...conditions,
            {
              left: values[0] ? `{{${values[0]}}}` : "",
              op: "equals",
              right: "",
            },
          ])
        }
        className="b-btn b-btn-ghost"
      >
        <FaIcon name="plus" className="w-3.5 h-3.5" />
        Add condition
      </button>
    </div>
  );
}
