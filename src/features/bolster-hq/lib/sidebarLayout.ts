import type { SavedSidebarItem, SidebarItem } from "../types";

/* The order of the sidebar is the company's, and one person's change shows for
   everyone. Direct messages are left out: they are each person's own and always
   come last. */

const GAP = 1000;
/** Two places closer than this are spread out before anything goes between them. */
const MIN_GAP = 0.001;

/** What the sidebar holds before anyone changes it. */
const BUILT_IN: SidebarItem[] = [
  { id: "canvas", title: "HQ canvas", position: 1 * GAP },
  { id: "myday", title: "My day", position: 2 * GAP },
  { id: "products", title: "Products", position: 3.5 * GAP },
  { id: "channels", title: "Channels", position: 4 * GAP },
  { id: "files", title: "Files", position: 5 * GAP },
].map((i) => ({ ...i, kind: "builtin", hidden: false }));

/** The one that can hold all of the above, see stuff/. */
const STUFF: SidebarItem = {
  id: "stuff",
  kind: "builtin",
  title: "Stuff",
  position: 0,
  // On from the start, for everyone. It used to be off until someone found it under
  // "Edit sidebar", so most people never saw it. A company that turned it off itself
  // keeps the sections: what is stored counts more than this.
  hidden: false,
};
/** What stays above "Stuff" when it is on: where everyone starts their day. */
export const ABOVE_STUFF = ["canvas", "myday"];

const MOD_PAGES_AT = 3 * GAP;

export interface ModPageEntry {
  key: string;
  title: string;
}

export const modItemId = (pageKey: string) => `mod:${pageKey}`;

/**
 * The sidebar's items in order, hidden ones included.
 *
 * Only what someone changed is stored. Anything HQ or a mod adds later therefore
 * shows up by itself, and a stored item whose mod is gone is left out.
 */
export function arrangeSidebar(
  stored: SavedSidebarItem[],
  modPages: ModPageEntry[],
): SidebarItem[] {
  const own: SidebarItem[] = [
    ...BUILT_IN,
    ...modPages.map(({ key, title }, i) => ({
      id: modItemId(key),
      kind: "mod" as const,
      title,
      position: MOD_PAGES_AT + i,
      hidden: false,
    })),
  ];
  return [
    ...own.map((item) => asStored(item, stored)),
    ...stored
      .filter((i) => i.kind === "link")
      .map((i) => ({
        ...i,
        title: i.title ?? "",
        position: i.position ?? 0,
        hidden: i.hidden ?? false,
      })),
  ].sort(byPlace);
}

/** With what someone changed about it. */
function asStored(item: SidebarItem, stored: SavedSidebarItem[]): SidebarItem {
  const now = stored.find((i) => i.id === item.id);
  return now
    ? {
        ...item,
        title: now.title || item.title,
        position: now.position ?? item.position,
        hidden: now.hidden ?? item.hidden,
      }
    : item;
}

/** "Stuff" is on for the company while this is not hidden. It is no part of the order
    of the others, because it takes their place. */
export const stuffItem = (stored: SavedSidebarItem[]) =>
  asStored(STUFF, stored);

const byPlace = (a: Placed, b: Placed) =>
  (a.position ?? Number.POSITIVE_INFINITY) -
    (b.position ?? Number.POSITIVE_INFINITY) || 0;

interface Placed {
  id: string;
  position?: number | null;
}

/** Channels in the company's order. New ones have no place yet and come last. */
export const inOrder = <T extends Placed>(items: T[]): T[] =>
  [...items].sort((a, b) =>
    a.position == null && b.position == null ? 0 : byPlace(a, b),
  );

/**
 * The places to save so that an item ends up at `to` in the list.
 *
 * Usually one, halfway between its new neighbours, so two people moving different
 * things do not undo each other. All of them when some have no place yet, or when
 * there is no room left in between.
 */
export function placesAfterMove(
  list: Placed[],
  id: string,
  to: number,
): { id: string; position: number }[] {
  const moved = list.find((i) => i.id === id);
  if (!moved) return [];
  return placesAt(
    list.filter((i) => i !== moved),
    [id],
    to,
    moved.position == null,
  );
}

/**
 * The places that put some items at `at` among others, in the order given.
 *
 * @param spread gives all of them a new place, also when there is room
 */
export function placesAt(
  others: Placed[],
  ids: string[],
  at: number,
  spread = false,
): { id: string; position: number }[] {
  const reach = GAP * (ids.length + 1);
  const before = others[at - 1]?.position;
  const after = others[at]?.position;
  const from = before ?? (after == null ? 0 : after - reach);
  const step = ((after ?? from + reach) - from) / (ids.length + 1);
  if (spread || others.some((i) => i.position == null) || step < MIN_GAP / 2)
    return [
      ...others.slice(0, at).map((i) => i.id),
      ...ids,
      ...others.slice(at).map((i) => i.id),
    ].map((id, n) => ({ id, position: (n + 1) * GAP }));
  return ids.map((id, n) => ({ id, position: from + step * (n + 1) }));
}

/**
 * What is saved after changing some items.
 *
 * Of an item changed for the first time only the change is saved. The rest still
 * follows HQ or its mod, and a colleague who changed something else about it at the
 * same moment keeps that: all of it used to be sent, which undid theirs.
 */
export function withSidebarChanges(
  stored: SavedSidebarItem[],
  changes: { item: SidebarItem; patch: Partial<SidebarItem> }[],
): SavedSidebarItem[] {
  const next = new Map(stored.map((i) => [i.id, i]));
  for (const { item, patch } of changes) {
    const { id, kind } = item;
    const now = next.get(id) ?? (kind === "link" ? item : { id, kind });
    next.set(id, { ...now, ...patch });
  }
  return [...next.values()];
}

/** The place for something new: last, so just above direct messages. */
export const lastPlace = (items: Placed[]) =>
  Math.max(0, ...items.map((i) => i.position ?? 0)) + GAP;
