import { FaIcon } from "../components/FaIcon";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { camelKey, uniqueKey } from "./definition";
import { INPUT_CLASS, Labelled } from "./fields";
import type { InputSpec, InputValues, ListField } from "./types";
import { useWorkflows } from "./useWorkflows";

/* Draws a trigger's or action's settings from its connector's description, so a
   new connector needs no screens of its own. */
export function InputFields({
  specs,
  values,
  onChange,
}: {
  specs: InputSpec[];
  values: InputValues;
  onChange: (values: InputValues) => void;
}) {
  const lists = useWorkflows((s) => s.lists);
  const listFields = lists.find((l) => l.id === values.listId)?.fields;
  return (
    <div className="space-y-4">
      {specs.map((spec) => {
        const set = (value: unknown) =>
          onChange({ ...values, [spec.key]: value });
        if (spec.type === "form") {
          return (
            <FieldsEditor
              key={spec.key}
              label={spec.label}
              fields={(values[spec.key] as ListField[]) ?? []}
              onChange={set}
            />
          );
        }
        if (spec.type === "values") {
          return (
            <ValuesEditor
              key={spec.key}
              label={spec.label}
              values={(values[spec.key] as Record<string, string>) ?? {}}
              suggestions={listFields?.map((f) => f.key)}
              onChange={set}
            />
          );
        }
        return (
          <Labelled key={spec.key} label={spec.label} optional={!spec.required}>
            <SimpleInput
              spec={spec}
              value={String(values[spec.key] ?? "")}
              onChange={set}
            />
          </Labelled>
        );
      })}
    </div>
  );
}

function SimpleInput({
  spec,
  value,
  onChange,
}: {
  spec: InputSpec;
  value: string;
  onChange: (value: string) => void;
}) {
  const channels = useBolsterHqStore((s) => s.channels);
  const agents = useBolsterHqStore((s) => s.agents);
  const people = useBolsterHqStore((s) => s.people);
  const lists = useWorkflows((s) => s.lists);

  const choices: Record<string, { id: string; name: string }[]> = {
    select: (spec.options ?? []).map((o) => ({ id: o, name: o })),
    channel: channels.map((c) => ({ id: c.id, name: `#${c.name}` })),
    agent: agents.map((a) => ({ id: a.id, name: a.handle })),
    person: people,
    list: lists,
  };
  const options = choices[spec.type];
  const common = {
    value,
    className: INPUT_CLASS,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  if (!options) {
    return spec.type === "textarea" ? (
      <textarea rows={4} placeholder={spec.placeholder} {...common} />
    ) : (
      <input type="text" placeholder={spec.placeholder} {...common} />
    );
  }
  return (
    <select {...common}>
      <option value="">Choose</option>
      {value && !options.some((o) => o.id === value) && (
        <option value={value}>{value}</option>
      )}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

function RemoveButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="p-2 rounded-(--b-radius) b-hover-btn shrink-0"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name="x" className="w-3.5 h-3.5" />
    </button>
  );
}

function ValuesEditor({
  label,
  values,
  suggestions,
  onChange,
}: {
  label: string;
  values: Record<string, string>;
  suggestions?: string[];
  onChange: (values: Record<string, string>) => void;
}) {
  const entries = Object.entries(values);
  const unused = suggestions?.filter((s) => !(s in values));
  const add = () =>
    onChange({
      ...values,
      [unused?.[0] ?? uniqueKey("field", Object.keys(values))]: "",
    });
  const rename = (from: string, to: string) => {
    if (to in values) return;
    onChange(
      Object.fromEntries(entries.map(([k, v]) => [k === from ? to : k, v])),
    );
  };
  return (
    <fieldset className="space-y-2">
      <legend
        className="text-sm font-medium mb-1.5"
        style={{ color: "var(--b-pitch)" }}
      >
        {label}
      </legend>
      {entries.map(([key, value], index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the key is being typed
        <div key={index} className="flex gap-2">
          {suggestions ? (
            <select
              value={key}
              onChange={(e) => rename(key, e.target.value)}
              aria-label="Field"
              className={`${INPUT_CLASS} max-w-44`}
            >
              {[key, ...(unused ?? [])].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={key}
              onChange={(e) => rename(key, e.target.value)}
              aria-label="Field"
              className={`${INPUT_CLASS} max-w-44`}
            />
          )}
          <input
            type="text"
            value={typeof value === "string" ? value : JSON.stringify(value)}
            onChange={(e) => onChange({ ...values, [key]: e.target.value })}
            aria-label={`Value for ${key}`}
            className={INPUT_CLASS}
          />
          <RemoveButton
            label={`Remove ${key}`}
            onClick={() =>
              onChange(Object.fromEntries(entries.filter(([k]) => k !== key)))
            }
          />
        </div>
      ))}
      <button type="button" onClick={add} className="b-btn b-btn-ghost">
        <FaIcon name="plus" className="w-3.5 h-3.5" />
        Add field
      </button>
    </fieldset>
  );
}

const TYPE_NAMES: Record<ListField["type"], string> = {
  text: "Short text",
  textarea: "Long text",
  select: "Choices",
  email: "Email",
  url: "Link",
};

/** Edits the questions of a form or the columns of a list. */
export function FieldsEditor({
  label,
  fields,
  onChange,
}: {
  label: string;
  fields: ListField[];
  onChange: (fields: ListField[]) => void;
}) {
  const set = (index: number, patch: Partial<ListField>) =>
    onChange(fields.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  return (
    <fieldset className="space-y-2">
      <legend
        className="text-sm font-medium mb-1.5"
        style={{ color: "var(--b-pitch)" }}
      >
        {label}
      </legend>
      {fields.map((field, index) => (
        <div
          // Keys stay the same when a label is edited, because steps and saved
          // items refer to them.
          key={field.key}
          className="space-y-2 p-3 rounded-(--b-radius)"
          style={{ border: "1px solid var(--b-line-card)" }}
        >
          <div className="flex gap-2">
            <input
              type="text"
              value={field.label}
              onChange={(e) => set(index, { label: e.target.value })}
              aria-label="Name"
              className={INPUT_CLASS}
            />
            <select
              value={field.type}
              onChange={(e) =>
                set(index, {
                  type: e.target.value as ListField["type"],
                  options:
                    e.target.value === "select"
                      ? (field.options ?? ["Option 1"])
                      : undefined,
                })
              }
              aria-label="Type"
              className={`${INPUT_CLASS} max-w-36`}
            >
              {Object.entries(TYPE_NAMES).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <RemoveButton
              label={`Remove ${field.label}`}
              onClick={() => onChange(fields.filter((_, i) => i !== index))}
            />
          </div>
          {field.type === "select" && (
            <input
              type="text"
              defaultValue={field.options?.join(", ")}
              onBlur={(e) =>
                set(index, {
                  options: e.target.value
                    .split(",")
                    .map((o) => o.trim())
                    .filter(Boolean),
                })
              }
              aria-label="Choices, separated by commas"
              placeholder="Choices, separated by commas"
              className={INPUT_CLASS}
            />
          )}
          <label
            className="flex items-center gap-2 text-xs"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <input
              type="checkbox"
              checked={Boolean(field.required)}
              onChange={(e) => set(index, { required: e.target.checked })}
              style={{ accentColor: "var(--b-check)" }}
            />
            Required
          </label>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          const name = `Question ${fields.length + 1}`;
          onChange([
            ...fields,
            {
              key: uniqueKey(
                camelKey(name),
                fields.map((f) => f.key),
              ),
              label: name,
              type: "text",
            },
          ]);
        }}
        className="b-btn b-btn-ghost"
      >
        <FaIcon name="plus" className="w-3.5 h-3.5" />
        Add field
      </button>
    </fieldset>
  );
}
