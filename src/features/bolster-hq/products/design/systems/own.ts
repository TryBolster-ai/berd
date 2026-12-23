import type { DesignSystem, SystemValues } from "../../types";

/* A design system says only what it sets itself, and takes the rest from the one it
   follows. The server gets all of its own values each time, because one that is left out
   follows again. */

export type Group = keyof SystemValues;
type Own = DesignSystem["own"];

export const isOwn = ({ own }: DesignSystem, group: Group, name: string) =>
  name in (own[group] ?? {});

export const ownCount = ({ own }: DesignSystem) =>
  Object.values(own).reduce(
    (count, values) => count + Object.keys(values ?? {}).length,
    0,
  );

export const withOwn = <G extends Group>(
  own: Own,
  group: G,
  name: string,
  value: SystemValues[G][string],
): Own => ({ ...own, [group]: { ...own[group], [name]: value } });

export const withoutOwn = (own: Own, group: Group, name: string): Own => ({
  ...own,
  [group]: Object.fromEntries(
    Object.entries(own[group] ?? {}).filter(([key]) => key !== name),
  ),
});

/** Who follows a value, at any distance, and who stopped because they set their own. */
export function followersOf(
  systems: DesignSystem[],
  id: string,
  group: Group,
  name: string,
): { change: DesignSystem[]; stay: DesignSystem[] } {
  const found = { change: [] as DesignSystem[], stay: [] as DesignSystem[] };
  for (const system of systems.filter((s) => s.parentId === id)) {
    if (isOwn(system, group, name)) {
      found.stay.push(system);
      continue;
    }
    const further = followersOf(systems, system.id, group, name);
    found.change.push(system, ...further.change);
    found.stay.push(...further.stay);
  }
  return found;
}
