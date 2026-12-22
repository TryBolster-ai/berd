import type { ReactNode } from "react";
import type { ListField } from "./types";

export const INPUT_CLASS = "b-input w-full px-3 py-2 text-sm";

export function Labelled({
  label,
  optional,
  help,
  children,
}: {
  label: string;
  optional?: boolean;
  help?: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="block space-y-1.5">
      <span
        className="block text-sm font-medium"
        style={{ color: "var(--b-pitch)" }}
      >
        {label}
        {optional && (
          <span className="font-normal" style={{ color: "var(--b-pitch-500)" }}>
            {" "}
            (optional)
          </span>
        )}
      </span>
      {children}
      {help && (
        <span className="block text-xs" style={{ color: "var(--b-pitch-500)" }}>
          {help}
        </span>
      )}
    </label>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      role="alert"
      className="text-sm"
      style={{ color: "var(--b-danger-ink)" }}
    >
      {children}
    </p>
  );
}

/** One question in a form, or one field of a list item. */
export function FieldInput({
  field,
  value,
  onChange,
  optionalHint = true,
}: {
  field: ListField;
  value: string;
  onChange: (value: string) => void;
  optionalHint?: boolean;
}) {
  const common = {
    value,
    className: INPUT_CLASS,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  return (
    <Labelled label={field.label} optional={optionalHint && !field.required}>
      {field.type === "textarea" ? (
        <textarea rows={5} {...common} />
      ) : field.type === "select" ? (
        <select {...common}>
          <option value="">Select an option</option>
          {/* A value from before the options changed stays visible. */}
          {value && !field.options?.includes(value) && (
            <option value={value}>{value}</option>
          )}
          {field.options?.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <input type={field.type === "email" ? "email" : "text"} {...common} />
      )}
    </Labelled>
  );
}

export const errorMessage = (err: unknown) =>
  err instanceof Error ? err.message : "Something went wrong";
