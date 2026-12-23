/** How far something is, from 0 to 1. Null when it cannot be told. */
export function Bar({ name, part }: { name: string; part: number | null }) {
  return (
    <div
      role="progressbar"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={part === null ? undefined : Math.round(part * 100)}
      className="h-1 mt-1.5 rounded-full overflow-hidden"
      style={{ background: "var(--b-cement-300)" }}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-200 ${part === null ? "animate-pulse" : ""}`}
        style={{
          width: part === null ? "100%" : `${part * 100}%`,
          background: "var(--b-blueprint)",
        }}
      />
    </div>
  );
}
