import { Muted, Pill, Section } from "../../parts";
import type { DesignSystem, SystemValues } from "../../types";
import { contrast, EASY_TO_READ, readOn, toOne } from "./contrast";
import { isOwn } from "./own";

export function Swatch({ colour }: { colour: string }) {
  return (
    <span
      className="block w-7 h-5 shrink-0 rounded-[4px]"
      style={{
        backgroundColor: colour,
        border: "1px solid var(--b-line-input)",
      }}
    />
  );
}

/** Every colour with its light and dark value, and whether text in it can be read. */
export function ColoursCard({
  system,
  parent,
  openName,
  onOpen,
}: {
  system: DesignSystem;
  parent: DesignSystem | undefined;
  openName: string | null;
  /** Left out for people who may not change them. */
  onOpen?: (name: string) => void;
}) {
  const { colours } = system.values;
  return (
    <Section title="Colours" help="Each has a light and a dark value">
      <div className="-mx-5 -mb-5 overflow-x-auto b-scroll">
        <table className="w-full min-w-[430px] text-xs text-left">
          <thead style={{ color: "var(--b-pitch-600)" }}>
            <tr>
              <th className="px-5 py-2 font-medium">Name</th>
              <th className="px-2 py-2 font-medium">Light</th>
              <th className="px-2 py-2 font-medium">Dark</th>
              {parent && <th className="px-2 py-2 font-medium">From</th>}
            </tr>
          </thead>
          <tbody style={{ color: "var(--b-pitch)" }}>
            {Object.entries(colours).map(([name, pair]) => (
              <tr
                key={name}
                style={{
                  borderTop: "1px solid var(--b-line-card)",
                  background:
                    name === openName ? "var(--b-selected-bg)" : undefined,
                }}
              >
                <th scope="row" className="px-5 py-2.5 text-sm font-medium">
                  {onOpen ? (
                    <button
                      type="button"
                      onClick={() => onOpen(name)}
                      aria-pressed={name === openName}
                      className="text-left hover:underline"
                    >
                      {name}
                    </button>
                  ) : (
                    name
                  )}
                </th>
                {(["light", "dark"] as const).map((look) => (
                  <td key={look} className="px-2 py-2.5">
                    <div className="flex items-center gap-2">
                      <Swatch colour={pair[look]} />
                      <span>
                        {pair[look]}
                        <Contrast name={name} look={look} colours={colours} />
                      </span>
                    </div>
                  </td>
                ))}
                {parent && (
                  <td className="px-2 py-2.5">
                    {isOwn(system, "colours", name) ? (
                      <Pill tone="info">Its own</Pill>
                    ) : (
                      <Muted className="whitespace-nowrap">{parent.name}</Muted>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function Contrast({
  name,
  look,
  colours,
}: {
  name: string;
  look: "light" | "dark";
  colours: SystemValues["colours"];
}) {
  const on = readOn(name, colours);
  if (!on) return null;
  const ratio = contrast(colours[name][look], colours[on][look]);
  if (ratio === null) return <Muted className="block">Not measured</Muted>;
  return ratio < EASY_TO_READ ? (
    <span className="block" style={{ color: "var(--b-danger-ink)" }}>
      Hard to read, {toOne(ratio)}
    </span>
  ) : (
    <Muted className="block">{toOne(ratio)}</Muted>
  );
}
