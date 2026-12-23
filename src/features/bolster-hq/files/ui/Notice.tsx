import type { ReactNode } from "react";

/** Words in the place of a file or a list, when there is none to show. */
export function Notice({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  /** What they can do about it. */
  children?: ReactNode;
}) {
  return (
    <div className="h-full grid place-items-center p-6 text-center">
      <div className="max-w-sm space-y-1.5">
        <h1 className="b-h text-xl">{title}</h1>
        {text && (
          <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
            {text}
          </p>
        )}
        {children && <div className="pt-2">{children}</div>}
      </div>
    </div>
  );
}
