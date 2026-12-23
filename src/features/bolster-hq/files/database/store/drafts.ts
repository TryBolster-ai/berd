import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import type { HqFile } from "../../types";
import type { NewRow } from "../api";
import { makeId } from "./ids";
import type { Database } from "./snapshot";

export interface HowToAdd {
  /** The page new rows start as a copy of. */
  template?: string | null;
  /** Makes templates instead of rows. */
  asTemplate?: boolean;
}

/** How new rows look until the server has made them. Those without a place go to the
    end. */
export function draftRows(
  { file, rows, templates }: Database,
  added: NewRow[],
  { template, asTemplate = false }: HowToAdd,
): HqFile[] {
  const me = useBolsterHqStore.getState().currentUserId;
  const at = new Date().toISOString();
  const last = rows.at(-1)?.position ?? 0;
  const from = templates.find((t) => t.id === template);
  return added.map((row, i) => ({
    ...file,
    id: makeId(),
    kind: "page",
    title: row.title ?? "",
    icon: row.icon ?? from?.icon ?? null,
    cover: null,
    parentId: file.id,
    position: row.position ?? last + i + 1,
    ownerId: me,
    access: null,
    props: {
      ...(asTemplate && { template: true }),
      values: { ...(from?.props?.values ?? {}), ...row.values },
    },
    createdBy: me,
    createdAt: at,
    updatedBy: me,
    updatedAt: at,
  }));
}
