import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../components/FaIcon";

export interface CheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  /** What it is for, where nothing beside it says so. */
  "aria-label"?: string;
  disabled?: boolean;
  className?: string;
}

/** Port of Bolster's Release 1010 square `18px` `rounded-[5px]` checkbox. */
export function Checkbox({
  checked,
  indeterminate = false,
  onChange,
  label,
  "aria-label": ariaLabel,
  disabled = false,
  className,
}: CheckboxProps) {
  const active = checked || indeterminate;
  return (
    <label
      className={cn(
        "inline-flex items-center gap-2 text-sm text-left select-none cursor-pointer",
        disabled && "opacity-50 pointer-events-none",
        className,
      )}
      style={{ color: "var(--b-pitch)" }}
    >
      <input
        type="checkbox"
        aria-label={ariaLabel}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span
        className="grid place-items-center w-[18px] h-[18px] shrink-0 rounded-[5px] border transition"
        style={{
          borderColor: active ? "var(--b-pitch)" : "var(--b-line-input)",
          background: active ? "var(--b-pitch)" : "transparent",
          color: "var(--b-white)",
        }}
      >
        {indeterminate ? (
          <FaIcon name="minus" className="w-2.5 h-2.5" />
        ) : checked ? (
          <FaIcon name="check" className="w-2.5 h-2.5" />
        ) : null}
      </span>
      {label && <span className="font-medium">{label}</span>}
    </label>
  );
}
