import {
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
} from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../components/FaIcon";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  icon?: FaIconName;
  align?: "left" | "right";
}

/** Bolster Release 1010 text/number input with optional label, hint, icon, and right-aligned
    `tabular-nums` support for numbers and currency. */
export function Input({
  label,
  hint,
  error,
  icon,
  align = "left",
  className,
  id: idProp,
  ...rest
}: InputProps) {
  const generatedId = useId();
  const id = idProp ?? generatedId;

  return (
    <div className="space-y-1">
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {icon && (
          <FaIcon
            name={icon}
            className="w-3.5 h-3.5 absolute left-3 pointer-events-none"
            style={{ color: "var(--b-pitch-500)" }}
          />
        )}
        <input
          id={id}
          {...rest}
          className={cn(
            "w-full h-9 rounded-(--b-radius-control) text-sm outline-none transition",
            icon ? "pl-9 pr-3" : "px-3",
            align === "right" && "text-right tabular-nums",
            "disabled:opacity-50",
            className,
          )}
          style={{
            background: "var(--b-white)",
            border: `1px solid ${error ? "var(--b-danger-ink)" : "var(--b-line-input)"}`,
            color: "var(--b-pitch)",
          }}
        />
      </div>
      {error ? (
        <p className="text-xs" style={{ color: "var(--b-danger-ink)" }}>
          {error}
        </p>
      ) : (
        hint && (
          <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export function Textarea({
  label,
  hint,
  error,
  className,
  id: idProp,
  rows = 3,
  ...rest
}: TextareaProps) {
  const generatedId = useId();
  const id = idProp ?? generatedId;

  return (
    <div className="space-y-1">
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          {label}
        </label>
      )}
      <textarea
        id={id}
        rows={rows}
        {...rest}
        className={cn(
          "w-full px-3 py-2 rounded-(--b-radius-control) text-sm outline-none transition resize-y",
          "disabled:opacity-50",
          className,
        )}
        style={{
          background: "var(--b-white)",
          border: `1px solid ${error ? "var(--b-danger-ink)" : "var(--b-line-input)"}`,
          color: "var(--b-pitch)",
        }}
      />
      {error ? (
        <p className="text-xs" style={{ color: "var(--b-danger-ink)" }}>
          {error}
        </p>
      ) : (
        hint && (
          <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}
