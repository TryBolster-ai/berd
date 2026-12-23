import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { ErrorText, INPUT_CLASS } from "../../../workflows/fields";
import { Pill, useAction } from "../../parts";
import type { ColourPair, DesignSystem, SystemValues } from "../../types";
import { productApi } from "../../useProducts";
import { Swatch } from "./ColoursCard";
import { contrast, EASY_TO_READ, readOn, toOne } from "./contrast";
import { followersOf, isOwn, withOwn, withoutOwn } from "./own";
import { CardSample } from "./Samples";

const LOOKS = [
  ["light", "Light"],
  ["dark", "Dark"],
] as const;

/** Changes one colour. What it would do is shown before it is saved, because every
    mock-up drawn with it changes at once. */
export function ColourEditor({
  system,
  parent,
  systems,
  name,
}: {
  system: DesignSystem;
  parent: DesignSystem | undefined;
  systems: DesignSystem[];
  name: string;
}) {
  const now = system.values.colours[name];
  const [draft, setDraft] = useState<ColourPair>(now);
  const { busy, error, run } = useAction();
  const card = useRef<HTMLElement>(null);
  // Below the colours on a phone, where nobody would see it open.
  useEffect(() => card.current?.scrollIntoView({ block: "nearest" }), []);

  const changed = draft.light !== now.light || draft.dark !== now.dark;
  const ready = Boolean(draft.light.trim() && draft.dark.trim());
  const after: SystemValues = {
    ...system.values,
    colours: { ...system.values.colours, [name]: draft },
  };
  const { change, stay } = followersOf(systems, system.id, "colours", name);
  const save = (own: DesignSystem["own"]) =>
    run(() => productApi.updateSystem(system.id, { own }));

  return (
    <section
      ref={card}
      aria-label={name}
      className="b-card p-5 space-y-4 min-w-0 @3xl:sticky @3xl:top-0"
    >
      <h2 className="b-h text-base flex items-center gap-2">
        {name}
        {changed && <Pill tone="info">Changed</Pill>}
      </h2>
      <div className="grid grid-cols-2 gap-2">
        {LOOKS.map(([look, label]) => (
          <label key={look} className="block space-y-1.5 min-w-0">
            <span
              className="block text-xs"
              style={{ color: "var(--b-pitch-600)" }}
            >
              {label}
            </span>
            <span className="relative block">
              <span className="absolute left-2 inset-y-0 flex items-center pointer-events-none">
                <Swatch colour={draft[look]} />
              </span>
              <input
                value={draft[look]}
                onChange={(e) => setDraft({ ...draft, [look]: e.target.value })}
                spellCheck={false}
                className={`${INPUT_CLASS} pl-11`}
              />
            </span>
          </label>
        ))}
      </div>
      <Readable name={name} colours={after.colours} />
      {changed && (
        <div className="space-y-2">
          <Heading>Before</Heading>
          <CardSample values={system.values} />
        </div>
      )}
      <div className="space-y-2">
        <Heading>{changed ? "After" : "How it looks"}</Heading>
        <CardSample values={after} />
      </div>
      {(change.length > 0 || stay.length > 0) && (
        <ul
          className="pt-4 space-y-1.5 text-xs"
          style={{
            borderTop: "1px solid var(--b-line-card)",
            color: "var(--b-body)",
          }}
        >
          {change.map((s) => (
            <li key={s.id}>{s.name} follows this colour, so it changes too</li>
          ))}
          {stay.map((s) => (
            <li key={s.id}>{s.name} has its own, so it stays as it is</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !changed || !ready}
          onClick={() =>
            save(
              withOwn(system.own, "colours", name, {
                light: draft.light.trim(),
                dark: draft.dark.trim(),
              }),
            )
          }
          className="b-btn b-btn-bolster"
        >
          Save
        </button>
        {changed && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setDraft(now)}
            className="b-btn b-btn-ghost"
          >
            Put it back
          </button>
        )}
        {parent && !changed && isOwn(system, "colours", name) && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await save(withoutOwn(system.own, "colours", name)))
                setDraft(parent.values.colours[name] ?? now);
            }}
            className="b-btn b-btn-secondary"
          >
            Follow {parent.name}
          </button>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </section>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <h3 className="text-xs font-medium" style={{ color: "var(--b-pitch)" }}>
      {children}
    </h3>
  );
}

/** Whether text in this colour can be read. Nothing for a colour no text is in. */
function Readable({
  name,
  colours,
}: {
  name: string;
  colours: SystemValues["colours"];
}) {
  const on = readOn(name, colours);
  if (!on) return null;
  return (
    <ul className="space-y-1 text-xs" style={{ color: "var(--b-body)" }}>
      {LOOKS.map(([look, label]) => {
        const ratio = contrast(colours[name][look], colours[on][look]);
        const hard = ratio !== null && ratio < EASY_TO_READ;
        const ground = on === "Card" ? "a card" : on;
        return (
          <li key={look} className="flex items-center gap-2">
            <FaIcon
              name={ratio === null ? "minus" : hard ? "warning" : "check"}
              className="w-3 h-3 shrink-0"
              style={hard ? { color: "var(--b-danger-ink)" } : undefined}
            />
            {ratio === null
              ? `${label}: not measured. HQ can measure a colour like #084bff`
              : `${label}: ${hard ? "hard" : "easy"} to read, ${toOne(ratio)} on ${ground}`}
          </li>
        );
      })}
    </ul>
  );
}
