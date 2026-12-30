import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  useState,
} from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../components/FaIcon";

export type BtnSeverity =
  | "primary"
  | "bolster"
  | "primary-yellow"
  | "info"
  | "secondary"
  | "tertiary"
  | "tertiary-borderless"
  | "danger";

export type BtnSize = "xs" | "sm" | "md" | "lg";

export interface BtnProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  severity?: BtnSeverity;
  size?: BtnSize;
  icon?: FaIconName;
  iconRight?: FaIconName;
  /** Async click handler: automatically shows a spinner and disables until settled. */
  action?: () => Promise<unknown> | unknown;
  onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"];
  loading?: boolean;
  square?: boolean;
  rounded?: boolean;
  children?: ReactNode;
}

const SIZE_CLASSES: Record<BtnSize, string> = {
  xs: "h-7 px-2 text-xs gap-1",
  sm: "h-8 px-2.5 text-xs gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  lg: "h-11 px-5 text-sm gap-2",
};

const SQUARE_CLASSES: Record<BtnSize, string> = {
  xs: "h-7 w-7 p-0",
  sm: "h-8 w-8 p-0",
  md: "h-9 w-9 p-0",
  lg: "h-11 w-11 p-0",
};

const SEVERITY_STYLES: Record<BtnSeverity, CSSProperties> = {
  primary: {
    background: "var(--b-pitch)",
    color: "var(--b-white)",
  },
  /* The colors of `.b-btn-bolster`, so that both kinds of button look the same. This had
     a background that was never defined and black text, which nobody could read when HQ
     is dark. */
  bolster: {
    background: "var(--b-btn-bolster-bg)",
    color: "var(--b-btn-bolster-fg)",
  },
  "primary-yellow": {
    background: "var(--b-yellow)",
    color: "#111111",
  },
  info: {
    background: "var(--b-focus)",
    color: "#ffffff",
  },
  secondary: {
    background: "var(--b-cement-200)",
    color: "var(--b-pitch)",
  },
  tertiary: {
    background: "var(--b-white)",
    color: "var(--b-pitch)",
    border: "1px solid var(--b-line-input)",
  },
  "tertiary-borderless": {
    background: "transparent",
    color: "var(--b-pitch-600)",
  },
  danger: {
    background: "var(--b-danger-ink)",
    color: "#ffffff",
  },
};

/**
 * Port of Bolster's `Btn.vue` (Release 1010): consistent `severity` tokens, `font-medium`
 * typography, and built-in async loading state via the `action` prop.
 */
export function Btn({
  severity = "secondary",
  size = "sm",
  icon,
  iconRight,
  action,
  onClick,
  loading: loadingProp = false,
  disabled = false,
  square = false,
  rounded = false,
  type = "button",
  className,
  style,
  children,
  ...rest
}: BtnProps) {
  const [running, setRunning] = useState(false);
  const busy = loadingProp || running;

  const handleClick: ButtonHTMLAttributes<HTMLButtonElement>["onClick"] = (
    e,
  ) => {
    onClick?.(e);
    if (!action || busy || disabled) return;
    const result = action();
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setRunning(true);
      void Promise.resolve(result).finally(() => setRunning(false));
    }
  };

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={handleClick}
      className={cn(
        "relative inline-flex items-center justify-center whitespace-nowrap select-none font-medium leading-none transition duration-150",
        "disabled:opacity-50 disabled:pointer-events-none hover:brightness-95 active:brightness-90",
        severity === "tertiary-borderless" && "hover:bg-(--b-cement-200)",
        rounded ? "rounded-full" : "rounded-(--b-radius-control)",
        square ? SQUARE_CLASSES[size] : SIZE_CLASSES[size],
        className,
      )}
      style={{ ...SEVERITY_STYLES[severity], ...style }}
    >
      {busy ? (
        <FaIcon name="refresh" spin className="w-3.5 h-3.5 shrink-0" />
      ) : (
        icon && <FaIcon name={icon} className="w-3.5 h-3.5 shrink-0" />
      )}
      {children}
      {!busy && iconRight && (
        <FaIcon name={iconRight} className="w-3.5 h-3.5 shrink-0" />
      )}
    </button>
  );
}
