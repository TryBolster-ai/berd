import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { Muted, usePersonName } from "../parts";
import type { Product } from "../types";

/* Pieces the setup, the spec and the settings of a product share. A change uses two of
   them as well: Choices in its options and sentence on its plan. */

const KINDS = {
  main: "b-btn-bolster",
  second: "b-btn-secondary",
  quiet: "b-btn-ghost",
} as const;

/** A button that also looks off while it is off, which .b-btn does not do itself. */
export function Button({
  kind = "second",
  icon,
  className,
  children,
  ...rest
}: Omit<ComponentProps<"button">, "type"> & {
  kind?: keyof typeof KINDS;
  icon?: FaIconName;
}) {
  return (
    <button
      type="button"
      {...rest}
      className={cn("b-btn", KINDS[kind], className)}
    >
      {icon && <FaIcon name={icon} className="w-3 h-3" />}
      {children}
    </button>
  );
}

/** A pencil. `label` says what it changes, because a page has many of them. */
export function EditButton({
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
      className="p-1.5 rounded-(--b-radius-control) b-hover-btn shrink-0"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name="pencil" className="w-3.5 h-3.5" />
    </button>
  );
}

/** One line of a card: what it is on the left, what it is set to on the right. The
    right part goes underneath where there is no room for both. */
export function Row({
  icon,
  title,
  help,
  end,
  children,
}: {
  icon?: FaIconName;
  title: ReactNode;
  help?: ReactNode;
  end?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className="py-3 last:pb-0 space-y-2"
      style={{ borderTop: "1px solid var(--b-line-card)" }}
    >
      <div className="flex items-center gap-3">
        {icon && (
          <FaIcon
            name={icon}
            className="w-4 h-4 shrink-0"
            style={{ color: "var(--b-pitch)" }}
          />
        )}
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex-1 min-w-40 break-words">
            <div
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              {title}
            </div>
            {help && <Muted className="block mt-0.5">{help}</Muted>}
          </div>
          {end && (
            <div className="flex items-center gap-2 max-w-full">{end}</div>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

/** What it is doing right now. It goes on without anyone watching. */
export function BusyLine({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="flex items-center gap-2 text-xs"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name="refresh" className="w-3 h-3" spin />
      {children}
    </p>
  );
}

/** A few answers to pick one from, each with what it means. The label is only read out
    where a title above says the same. */
export function Choices<T extends string>({
  label,
  hideLabel = false,
  choices,
  value,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  choices: { id: T; name: string; help: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <fieldset className="space-y-2 min-w-0">
      <legend
        className={hideLabel ? "sr-only" : "text-sm font-medium mb-1.5"}
        style={{ color: "var(--b-pitch)" }}
      >
        {label}
      </legend>
      {choices.map((c) => {
        const picked = c.id === value;
        return (
          <label
            key={c.id}
            className="flex items-start gap-3 px-3.5 py-3 rounded-(--b-radius) cursor-pointer outline-(--b-focus) has-[:focus-visible]:outline-2"
            style={{
              border: `1px solid ${picked ? "var(--b-focus)" : "var(--b-line-card)"}`,
              background: picked ? "var(--b-blueprint-50)" : undefined,
            }}
          >
            <input
              type="radio"
              name={label}
              checked={picked}
              onChange={() => onChange(c.id)}
              className="mt-0.5 w-4 h-4 shrink-0 outline-none"
              style={{ accentColor: "var(--b-check)" }}
            />
            <span className="min-w-0">
              <span
                className="block text-sm font-medium"
                style={{ color: "var(--b-pitch)" }}
              >
                {c.name}
              </span>
              <Muted className="block mt-0.5">{c.help}</Muted>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** Who to ask when you may not decide yourself: "Ada Cole or an admin". */
export function useWhoDecides(product: Product) {
  const nameOf = usePersonName();
  return product.responsibleId
    ? `${nameOf(product.responsibleId)} or an admin`
    : "an admin";
}

/** Ends with a full stop, so that another sentence can follow what someone wrote. */
export const sentence = (text: string) =>
  /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;
