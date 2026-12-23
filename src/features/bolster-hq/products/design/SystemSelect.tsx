import { FaIcon } from "../../components/FaIcon";
import type { DesignSystem } from "../types";

/** Picks a design system. Drawn by HQ and not by the browser, because Safari puts a grey
    button there that fits neither light nor dark. */
export function SystemSelect({
  label,
  systems,
  value,
  disabled,
  onChange,
}: {
  label: string;
  systems: DesignSystem[];
  value: string;
  disabled?: boolean;
  onChange: (systemId: string) => void;
}) {
  return (
    <span className="relative min-w-0 shrink-0">
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="b-input appearance-none max-w-40 h-8 pl-3 pr-8 truncate"
        style={{ fontSize: 12 }}
      >
        {!systems.some((s) => s.id === value) && (
          <option value={value}>One that is gone</option>
        )}
        {systems.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <FaIcon
        name="chevronDown"
        className="absolute right-2.5 top-[11px] w-2.5 h-2.5 pointer-events-none"
        style={{ color: "var(--b-pitch-600)", fontSize: 10 }}
      />
    </span>
  );
}
