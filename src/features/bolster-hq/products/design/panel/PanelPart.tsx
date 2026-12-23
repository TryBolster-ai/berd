import type { ReactNode } from "react";

/** One part of the side panel, with a line above it. */
export function PanelPart({
  title,
  end,
  children,
}: {
  title: string;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="pt-4 mt-4 space-y-2"
      style={{ borderTop: "1px solid var(--b-line-card)" }}
    >
      <div className="flex items-center justify-between gap-3 ">
        <h3 className="b-h text-sm">{title}</h3>
        {end}
      </div>
      {children}
    </section>
  );
}
