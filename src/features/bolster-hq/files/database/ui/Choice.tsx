import { cn } from "@/shared/lib/cn";
import type { FaIconName } from "../../../components/FaIcon";
import { FaIcon } from "../../../components/FaIcon";
import { DropMenu } from "../../ui/Menu";

export interface ChoiceItem<T extends string> {
  id: T;
  name: string;
  icon?: FaIconName;
}

/** A setting with one of a few values: the button says which, and opens the rest. */
export function Choice<T extends string>({
  label,
  items,
  value,
  onChange,
  placeholder = "Choose",
  className,
}: {
  /** Read out before the value. */
  label: string;
  items: ChoiceItem<T>[];
  value: T | null | undefined;
  onChange: (id: T) => void;
  placeholder?: string;
  className?: string;
}) {
  const now = items.find((i) => i.id === value);
  return (
    <DropMenu
      align="start"
      entries={items.map((i) => ({
        label: i.name,
        icon: i.icon,
        checked: i.id === value,
        onSelect: () => onChange(i.id),
      }))}
    >
      <button
        type="button"
        aria-label={`${label}: ${now?.name ?? placeholder}`}
        className={cn("b-db-choice", className)}
      >
        {now?.icon && <FaIcon name={now.icon} className="h-3.5 w-3.5" />}
        <span className="min-w-0 flex-1 truncate text-left">
          {now?.name ?? <span className="b-db-quiet">{placeholder}</span>}
        </span>
        <FaIcon name="chevronDown" className="h-2.5 w-2.5 shrink-0" />
      </button>
    </DropMenu>
  );
}

/** A setting on a line with its name in front. */
export function Setting({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 px-2 py-1">
      <span className="w-24 shrink-0">{name}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
