import type { ReactNode } from "react";
import { FaIcon, type FaIconName } from "./FaIcon";

export const TONES = {
  plain: { background: "var(--b-cement-200)", color: "var(--b-pitch-600)" },
  info: {
    background: "var(--b-blueprint-50)",
    color: "var(--b-blueprint-600)",
  },
  warn: { background: "var(--b-orange-100)", color: "var(--b-orange-900)" },
  bad: { background: "var(--b-red-100)", color: "var(--b-danger-ink)" },
  // Yellow stays yellow in dark mode, so its text stays black.
  you: { background: "var(--b-yellow)", color: "var(--b-fixed-black)" },
} as const;
export type Tone = keyof typeof TONES;

/** A word or two about the state of something. */
export function Pill({
  tone = "plain",
  icon,
  children,
}: {
  tone?: Tone;
  icon?: FaIconName;
  children: ReactNode;
}) {
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0"
      style={TONES[tone]}
    >
      {icon && <FaIcon name={icon} className="w-3 h-3" />}
      {children}
    </span>
  );
}
