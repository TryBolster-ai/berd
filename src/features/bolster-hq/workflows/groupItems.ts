import type { HqList, ListItem } from "./types";

export interface ItemGroup {
  name: string;
  items: ListItem[];
}

/** Lists open grouped by status, or by their first choice field. */
export function defaultGroupKey(list: HqList): string {
  const selects = list.fields.filter((f) => f.type === "select");
  return (selects.find((f) => f.key === "status") ?? selects[0])?.key ?? "";
}

/* Groups follow the order of the field's options, so a tracker reads from new to
   done. Empty groups are left out; values that are no longer an option come last. */
export function groupItems(
  list: HqList,
  items: ListItem[],
  groupKey: string,
): ItemGroup[] {
  if (!groupKey) return [{ name: "All items", items }];
  const order = list.fields.find((f) => f.key === groupKey)?.options ?? [];
  const groups = new Map<string, ListItem[]>(order.map((o) => [o, []]));
  for (const item of items) {
    const name = item.values[groupKey] || "None";
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups]
    .filter(([, group]) => group.length > 0)
    .map(([name, group]) => ({ name, items: group }));
}

export function searchItems(items: ListItem[], query: string): ListItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((i) =>
    Object.values(i.values).some((v) => v.toLowerCase().includes(q)),
  );
}
