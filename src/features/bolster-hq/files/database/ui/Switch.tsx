import { cn } from "@/shared/lib/cn";

/** Something that is on or off, on a line with its name. */
export function Switch({
  label,
  on,
  onChange,
  disabled = false,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      className="b-db-line w-full"
      onClick={() => onChange(!on)}
    >
      <span className="flex-1 text-left">{label}</span>
      <span aria-hidden="true" className={cn("b-db-switch", on && "is-on")}>
        <span />
      </span>
    </button>
  );
}
