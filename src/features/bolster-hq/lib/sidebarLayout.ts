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
  const changed = new Map(stored.map((i) => [i.id, i]));
  return [
    ...own.map((item) => {
      const now = changed.get(item.id);
      return now
        ? {
            ...item,
            title: now.title || item.title,
            position: now.position ?? item.position,
            hidden: now.hidden ?? item.hidden,
          }
        : item;
    }),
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
  const rest = list.filter((i) => i !== moved);
  const next = [...rest.slice(0, to), moved, ...rest.slice(to)];
  const before = rest[to - 1]?.position;
  const after = rest[to]?.position;
  const noRoom = before != null && after != null && after - before < MIN_GAP;
  if (noRoom || list.some((i) => i.position == null))
    return next.map((i, n) => ({ id: i.id, position: (n + 1) * GAP }));
  const position =
    before == null
      ? (after ?? 2 * GAP) - GAP
      : after == null
        ? before + GAP
        : (before + after) / 2;
  return [{ id, position }];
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
