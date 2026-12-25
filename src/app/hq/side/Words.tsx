import type { ReactNode } from "react";
import { Muted } from "@/features/bolster-hq/products/parts";

/** What is the matter, and under it a sentence more about it. */
export function Words({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p
        className="text-sm font-medium break-words"
        style={{ color: "var(--b-pitch)" }}
      >
        {title}
      </p>
      {children && <Muted className="block break-words">{children}</Muted>}
    </div>
  );
}
