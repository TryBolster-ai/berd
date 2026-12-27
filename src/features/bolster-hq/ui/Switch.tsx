import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** Port of Bolster's `DsSwitch.vue` toggle switch. */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className,
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "inline-flex items-start gap-2.5 text-left select-none disabled:opacity-50",
        className,
      )}
    >
      <span
        className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 mt-0.5"
        style={{
          background: checked ? "var(--b-focus)" : "var(--b-cement-200)",
        }}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-150",
            checked ? "translate-x-4.5" : "translate-x-0.5",
          )}
        />
      </span>
      {(label || description) && (
        <span className="min-w-0">
          {label && (
            <span
              className="block text-sm font-medium leading-5"
              style={{ color: "var(--b-pitch)" }}
            >
              {label}
            </span>
          )}
          {description && (
            <span
              className="block text-xs mt-0.5"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {description}
            </span>
          )}
        </span>
      )}
    </button>
  );
}
