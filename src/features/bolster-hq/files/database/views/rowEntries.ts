import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { keyName } from "../../drive/keyNames";
import { tell, tellDone, tellProblem } from "../../drive/tell";
import { fileLink } from "../../links";
import type { HqFile } from "../../types";
import type { MenuEntry } from "../../ui/Menu";
import { databaseActions } from "../store/actions";
import { realId } from "../store/ids";
import type { ViewHere } from "../ViewContext";

/** Deletes rows, with a moment to think again. */
export function trashRows(databaseId: string, ids: string[]) {
  const untrash = databaseActions.trash(databaseId, ids);
  tell(ids.length === 1 ? "Row deleted" : `${ids.length} rows deleted`, {
    action: { label: "Undo", onClick: untrash },
  });
}

/** The menu of a row or a card, the same in every view. */
export function rowEntries(
  here: ViewHere,
  rows: HqFile[],
  {
    group,
    more = [],
  }: {
    group?: string /** What only this view can do. */;
    more?: MenuEntry[];
  } = {},
): MenuEntry[] {
  const [row] = rows;
  if (!row) return [];
  const { databaseId, readOnly } = here;
  const isOne = rows.length === 1;
  const id = realId(row.id);
  const open: MenuEntry[] = [
    {
      label: "Open",
      icon: "panelRight",
      keys: keyName("Mod+Enter"),
      onSelect: () => here.openRow(row.id),
    },
    {
      label: "Open as a full page",
      icon: "expand",
      onSelect: () => useBolsterHqStore.getState().openFile(id),
    },
    {
      label: "Copy link",
      icon: "link",
      onSelect: () =>
        navigator.clipboard
          .writeText(fileLink(id))
          .then(() => tellDone("Link copied"), tellProblem),
    },
  ];
  if (readOnly) return isOne ? open : [];
  const at = here.rows.findIndex((r) => r.id === row.id);
  const insert = (before: string | null) => {
    here.addRow({ group, before });
  };
  return [
    ...(isOne ? [...open, "line" as const] : []),
    ...more,
    ...(isOne && here.view.sorts.length === 0
      ? [
          {
            label: "Insert above",
            icon: "arrowUp" as const,
            onSelect: () => insert(row.id),
          },
          {
            label: "Insert below",
            icon: "arrowDown" as const,
            onSelect: () => insert(here.rows[at + 1]?.id ?? null),
          },
        ]
      : []),
    {
      label: isOne ? "Duplicate" : `Duplicate ${rows.length} rows`,
      icon: "copy",
      keys: keyName("Mod+D"),
      onSelect: () =>
        void databaseActions.duplicate(
          databaseId,
          rows.map((r) => r.id),
        ),
    },
    "line",
    {
      label: isOne ? "Delete" : `Delete ${rows.length} rows`,
      icon: "trash",
      danger: true,
      onSelect: () =>
        trashRows(
          databaseId,
          rows.map((r) => r.id),
        ),
    },
  ];
}
