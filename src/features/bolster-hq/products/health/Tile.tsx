import { Muted } from "../parts";

/** One number, what it is, and what it is compared with. */
export function Tile({
  value,
  label,
  note,
}: {
  value: string;
  label: string;
  note?: string;
}) {
  return (
    <div
      className="rounded-(--b-radius) p-3 min-w-0"
      style={{ border: "1px solid var(--b-line-card)" }}
    >
      <p className="b-h text-lg leading-7">{value}</p>
      <p className="text-xs font-medium" style={{ color: "var(--b-pitch)" }}>
        {label}
      </p>
      {note && <Muted className="block">{note}</Muted>}
    </div>
  );
}
