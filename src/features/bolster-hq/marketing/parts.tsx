import { type CSSProperties, type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { copyToClipboard } from "../platform/bridge";
import { Btn, Input } from "../ui";
import { type AdPlatformId, PLATFORM_BY_ID } from "./types";

export const QUIET: CSSProperties = { color: "var(--b-pitch-500)" };
export const STRONG: CSSProperties = { color: "var(--b-pitch)" };
const MONO: CSSProperties = { fontFamily: "var(--b-font-mono)" };
export const SUNKEN: CSSProperties = { background: "var(--b-cement-100)" };

export async function copy(text: string, said: string) {
  await copyToClipboard(text);
  toast.success(said);
}

/** One of a few, side by side. */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string; help?: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <fieldset
      aria-label={label}
      className={cn(
        "inline-flex items-center p-0.5 rounded-full text-[11px]",
        className,
      )}
      style={SUNKEN}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            title={o.help}
            onClick={() => onChange(o.value)}
            className="px-2 py-0.5 rounded-full font-medium tabular-nums whitespace-nowrap transition"
            style={on ? { background: "var(--b-white)", ...STRONG } : QUIET}
          >
            {o.label}
          </button>
        );
      })}
    </fieldset>
  );
}

/** Narrows a list, or switches something on. */
export function Pill({
  on,
  accent = "var(--b-pitch)",
  onClick,
  children,
}: {
  on: boolean;
  accent?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="px-2.5 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap transition"
      style={
        on
          ? {
              background: accent,
              color: accent.startsWith("#") ? "#ffffff" : "var(--b-white)",
            }
          : { background: "var(--b-cement-200)", color: "var(--b-pitch-700)" }
      }
    >
      {children}
    </button>
  );
}

export const PlatformDot = ({ id }: { id: AdPlatformId }) => (
  <span
    title={PLATFORM_BY_ID[id]?.label}
    className="w-2 h-2 rounded-full shrink-0"
    style={{ background: PLATFORM_BY_ID[id]?.accent ?? "var(--b-pitch-300)" }}
  />
);

export function Section({
  title,
  badge,
  actions,
  children,
}: {
  title: string;
  badge?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="b-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-medium" style={STRONG}>
            {title}
          </h2>
          {badge}
        </div>
        {actions && <div className="flex items-center gap-1.5">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Words that explain, under what they are about. */
export const Help = ({ children }: { children: ReactNode }) => (
  <p
    className="text-xs leading-relaxed"
    style={{ color: "var(--b-pitch-600)" }}
  >
    {children}
  </p>
);

export const Problem = ({ children }: { children: ReactNode }) => (
  <p
    role="alert"
    className="text-xs leading-relaxed"
    style={{ color: "var(--b-danger-ink)" }}
  >
    {children}
  </p>
);

/** Text to put somewhere else. */
export function CopyLine({
  text,
  label,
  said = "Copied",
}: {
  text: string;
  label: string;
  said?: string;
}) {
  return (
    <div
      className="pl-3 pr-1.5 py-1.5 rounded-(--b-radius-control) flex items-center justify-between gap-2 text-[11px]"
      style={SUNKEN}
    >
      <code className="truncate" style={{ ...STRONG, ...MONO }} title={text}>
        {text}
      </code>
      <Btn
        size="xs"
        aria-label={`Copy ${label}`}
        action={() => copy(text, said)}
      >
        Copy
      </Btn>
    </div>
  );
}

type InputFields = Omit<Parameters<typeof Input>[0], "label" | "hint">;

/** A field with its name above it and what it is for below. */
export const Field = ({
  label,
  help,
  ...input
}: InputFields & { label: string; help?: string }) => (
  <div className="space-y-1">
    <Input label={label} className="w-full" {...input} />
    {help && <Help>{help}</Help>}
  </div>
);

/** A field that saves itself when somebody leaves it or presses Enter. Not with every
    letter: each save goes to everyone who looks at the hub. */
export function SavedField({
  value,
  onSave,
  help,
  ...input
}: Omit<InputFields, "value" | "onChange" | "onBlur" | "onKeyDown"> & {
  label?: string;
  help?: string;
  value: string;
  onSave: (value: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Input
        {...input}
        value={typed ?? value}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => {
          const next = typed?.trim();
          setTyped(null);
          if (next !== undefined && next !== value) onSave(next);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      {help && <Help>{help}</Help>}
    </div>
  );
}

/** What can be done with everything that is ticked. */
export function SelectionBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) {
  if (!count) return null;
  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30">
      <div
        role="toolbar"
        aria-label="With the selected"
        className="rounded-full px-3.5 py-2 flex items-center gap-2 text-xs"
        style={{
          background: "var(--b-fixed-black)",
          color: "#ffffff",
          boxShadow: "var(--b-shadow-md)",
        }}
      >
        <span className="font-medium tabular-nums px-1">{count} selected</span>
        {children}
        <button
          type="button"
          onClick={onClear}
          className="px-2 py-1 opacity-75 hover:opacity-100"
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/** A dialog that does one thing, also on Enter. It closes when that worked. */
export function FormDialog({
  title,
  action,
  danger = false,
  disabled = false,
  onDo,
  onClose,
  children,
}: {
  title: string;
  /** The word on the button. */
  action: string;
  danger?: boolean;
  disabled?: boolean;
  /** Gives back null when it did not work. */
  onDo: () => Promise<unknown>;
  onClose: () => void;
  children: ReactNode;
}) {
  const form = useId();
  return (
    <HqDialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            type="submit"
            form={form}
            severity={danger ? "danger" : "bolster"}
            disabled={disabled}
            action={async () => {
              if (await onDo()) onClose();
            }}
          >
            {action}
          </Btn>
        </>
      }
    >
      {/* Enter in a field presses the button, which does the work. */}
      <form
        id={form}
        className="space-y-3"
        onSubmit={(e) => e.preventDefault()}
      >
        {children}
      </form>
    </HqDialog>
  );
}

/** A list that can be folded, with the chevron that turns. */
export const Chevron = ({ open }: { open: boolean }) => (
  <FaIcon
    name="chevronRight"
    className={cn(
      "w-2.5 h-2.5 transition-transform duration-200 motion-reduce:transition-none",
      open && "rotate-90",
    )}
  />
);

export const TH = "font-medium px-3 py-2 whitespace-nowrap";
export const HEAD_ROW: CSSProperties = {
  ...SUNKEN,
  color: "var(--b-pitch-600)",
  borderBottom: "1px solid var(--b-line-card)",
};
export const ROW: CSSProperties = {
  borderBottom: "1px solid var(--b-line-card)",
};
