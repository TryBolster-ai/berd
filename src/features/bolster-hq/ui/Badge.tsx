import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../components/FaIcon";

export type BadgeTone =
  | "plain"
  | "info"
  | "warn"
  | "danger"
  | "success"
  | "brand";

const TONE_STYLES: Record<BadgeTone, CSSProperties> = {
  plain: {
    background: "var(--b-cement-200)",
    color: "var(--b-pitch-700)",
  },
  info: {
    background: "color-mix(in srgb, var(--b-focus) 14%, transparent)",
    color: "var(--b-focus)",
  },
  warn: {
    background: "color-mix(in srgb, var(--b-orange-900) 16%, transparent)",
    color: "var(--b-orange-900)",
  },
  danger: {
    background: "color-mix(in srgb, var(--b-danger-ink) 15%, transparent)",
    color: "var(--b-danger-ink)",
  },
  success: {
    background: "color-mix(in srgb, var(--b-green-900) 15%, transparent)",
    color: "var(--b-green-900)",
  },
  brand: {
    background: "var(--b-yellow)",
    color: "#111111",
  },
};

export interface BadgeProps {
  tone?: BadgeTone;
  icon?: FaIconName;
  children: ReactNode;
  className?: string;
}

/** Port of Bolster's `Badge.vue` / `Tag` tinted semantic pill. */
export function Badge({
  tone = "plain",
  icon,
  children,
  className,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 tabular-nums whitespace-nowrap",
        className,
      )}
      style={TONE_STYLES[tone]}
    >
      {icon && <FaIcon name={icon} className="w-3 h-3 shrink-0" />}
      {children}
    </span>
  );
}
