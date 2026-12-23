import { type CSSProperties, useState } from "react";
import { ErrorText, INPUT_CLASS } from "../../../workflows/fields";
import { Muted, Pill, Section, useAction } from "../../parts";
import type { DesignSystem } from "../../types";
import { productApi } from "../../useProducts";
import { isOwn, withOwn, withoutOwn } from "./own";
import { systemStyle } from "./systemCss";

type TextGroup = "type" | "shape";

const isSize = (value: string) => /^[\d.]+(px|rem|em)$/.test(value.trim());

/** A font or a size is shown on its own name, so the list reads as a sample. */
const typeLook = (name: string, value: string): CSSProperties =>
  isSize(value)
    ? {
        fontSize: value,
        fontFamily: /title|heading/i.test(name)
          ? "var(--type-heading-font)"
          : "var(--type-font)",
      }
    : { fontFamily: value };

/** Type, or corners and spacing: each value with a small sample, changed in its row. */
export function ValuesCard({
  title,
  group,
  system,
  parent,
  mayChange,
}: {
  title: string;
  group: TextGroup;
  system: DesignSystem;
  parent: DesignSystem | undefined;
  mayChange: boolean;
}) {
  const values = Object.entries(system.values[group]);
  return (
    <Section title={title}>
      <ul style={systemStyle(system.values, false)}>
        {values.map(([name, value]) => (
          <ValueRow
            key={name}
            {...{ group, name, value, system, parent, mayChange }}
          />
        ))}
      </ul>
    </Section>
  );
}

function ValueRow({
  group,
  name,
  value,
  system,
  parent,
  mayChange,
}: {
  group: TextGroup;
  name: string;
  value: string;
  system: DesignSystem;
  parent: DesignSystem | undefined;
  mayChange: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const own = isOwn(system, group, name);
  const save = async (next: DesignSystem["own"]) => {
    if (await run(() => productApi.updateSystem(system.id, { own: next })))
      setDraft(null);
  };
  return (
    <li
      className="py-2.5 space-y-2"
      style={{ borderTop: "1px solid var(--b-line-card)" }}
    >
      <div className="flex items-center gap-3">
        <span
          className="flex-1 min-w-0 truncate text-sm"
          style={{
            color: "var(--b-pitch)",
            ...(group === "type" && typeLook(name, value)),
          }}
        >
          {name}
        </span>
        {parent && own && <Pill tone="info">Its own</Pill>}
        {group === "shape" && <ShapeLook name={name} value={value} />}
        <Muted className="max-w-40 truncate">{value}</Muted>
        {mayChange && draft === null && (
          <button
            type="button"
            onClick={() => setDraft(value)}
            aria-label={`Change ${name}`}
            className="text-xs font-medium hover:underline"
            style={{ color: "var(--b-blueprint)" }}
          >
            Change
          </button>
        )}
      </div>
      {draft !== null && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save(withOwn(system.own, group, name, draft.trim()));
          }}
        >
          <input
            aria-label={name}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            spellCheck={false}
            className={INPUT_CLASS}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || !draft.trim() || draft.trim() === value}
              className="b-btn b-btn-primary"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="b-btn b-btn-ghost"
            >
              Cancel
            </button>
            {parent && own && (
              <button
                type="button"
                disabled={busy}
                onClick={() => save(withoutOwn(system.own, group, name))}
                className="b-btn b-btn-secondary"
              >
                Follow {parent.name}
              </button>
            )}
          </div>
          <ErrorText>{error}</ErrorText>
        </form>
      )}
    </li>
  );
}

/** A corner as a corner, any other size as a bar that long. */
function ShapeLook({ name, value }: { name: string; value: string }) {
  if (!isSize(value)) return null;
  const line = "2px solid var(--b-pitch-500)";
  return /corner/i.test(name) ? (
    <span
      aria-hidden="true"
      className="w-6 h-6 shrink-0"
      style={{ borderTop: line, borderLeft: line, borderTopLeftRadius: value }}
    />
  ) : (
    <span
      aria-hidden="true"
      className="h-2 max-w-20 shrink-0 rounded-[2px]"
      style={{ width: value, background: "var(--b-pitch-300)" }}
    />
  );
}
