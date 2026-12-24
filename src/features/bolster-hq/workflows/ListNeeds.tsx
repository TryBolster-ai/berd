import { AppNeeds } from "../apps/AppNeeds";
import type { Need } from "../apps/needs";
import type { HqList, Workflow } from "./types";
import { useWorkflows } from "./useWorkflows";

/**
 * What the workflows of a list need: those that put things in it, and those that run when
 * it changes. One that is turned off needs nothing.
 *
 * A list does not know what it is for. This is read from its workflows, so it holds for a
 * bug tracker and for whatever else people build.
 */
function needsOf(list: HqList, workflows: Workflow[]): Need[] {
  const used = new Map<string, { ids: Set<string>; by: Set<string> }>();
  for (const { name, channelId, enabled, definition } of workflows) {
    const parts = [definition.trigger, ...definition.steps];
    const isOfList = parts.some(
      (p) => ("config" in p ? p.config : p.input).listId === list.id,
    );
    if (!enabled || channelId !== list.channelId || !isOfList) continue;
    for (const { connectorId, connectionId } of parts) {
      // What is part of HQ itself uses none.
      if (!connectionId) continue;
      const { ids, by } = used.get(connectorId) ?? {
        ids: new Set<string>(),
        by: new Set<string>(),
      };
      used.set(connectorId, { ids: ids.add(connectionId), by: by.add(name) });
    }
  }
  return [...used].map(([app, { ids, by }]) => ({
    apps: [app],
    why: "The workflows of this list use it.",
    uses: {
      ids: [...ids],
      instead: `Choose another one in the workflows that use it: ${[...by].join(", ")}.`,
    },
  }));
}

/** Above a list, what its workflows cannot do their work without. Somebody could
    disconnect GitHub, and a bug tracker went on taking bugs that never became issues and
    said nothing. */
export function ListNeeds({ list }: { list: HqList }) {
  const needs = needsOf(
    list,
    useWorkflows((s) => s.workflows),
  );
  return needs.length > 0 && <AppNeeds needs={needs} />;
}
