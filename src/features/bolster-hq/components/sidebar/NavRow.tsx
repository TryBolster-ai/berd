import type { ReactNode } from "react";

/** One line of the sidebar: what it is on the left, a count or lock on the right. */
export function NavRow({
  icon,
  label,
  end,
  active = false,
  quiet = false,
  href,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  end?: ReactNode;
  active?: boolean;
  /** Normal weight, for names of people and agents. */
  quiet?: boolean;
  /** Opens a website in a new window instead of a screen in HQ. */
  href?: string;
  onClick?: (e: React.MouseEvent) => void;
}) {
  const shared = {
    onClick,
    className: `w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-(--b-radius) text-sm leading-5 text-left transition ${quiet ? "" : "font-medium"}`,
    style: active
      ? {
          background: "var(--b-nav-active-bg)",
          color: "var(--b-nav-active-fg)",
        }
      : { color: "var(--b-pitch)" },
  };
  const content = (
    <>
      <span className="flex items-center gap-2 min-w-0">
        {icon}
        <span className="truncate">{label}</span>
      </span>
      {end}
    </>
  );
  return href ? (
    <a {...shared} href={href} target="_blank" rel="noopener noreferrer">
      {content}
    </a>
  ) : (
    <button {...shared} type="button" aria-current={active || undefined}>
      {content}
    </button>
  );
}

export function NavCount({ children }: { children: ReactNode }) {
  return (
    <span
      className="text-xs px-1.5 py-0.5 rounded-full shrink-0"
      style={{ background: "var(--b-cement-200)", color: "var(--b-pitch-600)" }}
    >
      {children}
    </span>
  );
}
