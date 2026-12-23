import { type Column, numberText } from "../model";
import { locale } from "../store/clock";

/** A number, or how far it is on the way to one. A percentage is on its way to all of
    it, and any other number to what the column says. */
export function NumberLook({
  column,
  value,
}: {
  column: Column;
  value: number;
}) {
  const text = numberText(value, column, locale());
  if (column.show !== "bar") return <span className="b-db-number">{text}</span>;
  const whole = column.format === "percent" ? 1 : (column.of ?? 100);
  const part = whole > 0 ? Math.min(1, Math.max(0, value / whole)) : 0;
  return (
    <span className="flex w-full items-center gap-2">
      <span className="b-db-bar">
        <span style={{ width: `${part * 100}%` }} />
      </span>
      <span className="b-db-number shrink-0">{text}</span>
    </span>
  );
}
