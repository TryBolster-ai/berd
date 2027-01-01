import type { AdCreative, CreativeStage } from "../types";

/** In the order that they are listed. */
export const GROUPS: {
  id: string;
  label: string;
  dot: string;
  stages: CreativeStage[];
}[] = [
  { id: "winners", label: "Winners", dot: "#16a34a", stages: ["winner"] },
  { id: "live", label: "Live", dot: "#2b6bff", stages: ["live"] },
  {
    id: "making",
    label: "In production",
    dot: "#d97706",
    stages: ["produce", "edit", "qa"],
  },
  {
    id: "brief",
    label: "Brief and script",
    dot: "#8a8285",
    stages: ["brief", "script"],
  },
];
const GROUP_OF = new Map(
  GROUPS.flatMap((g) => g.stages.map((stage) => [stage, g.id] as const)),
);

/** The ads in the order of the list, and those of each group. Killed ones are apart. */
export function sortByGroup(creatives: AdCreative[]) {
  const of = new Map<string, AdCreative[]>(GROUPS.map((g) => [g.id, []]));
  const killed: AdCreative[] = [];
  for (const c of creatives)
    (of.get(GROUP_OF.get(c.stage) ?? "") ?? killed).push(c);
  return { of, killed, inOrder: GROUPS.flatMap((g) => of.get(g.id) ?? []) };
}
