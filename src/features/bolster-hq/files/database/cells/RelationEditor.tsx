import { FaIcon } from "../../../components/FaIcon";
import { FileIcon } from "../../FileIcon";
import { canDo, titleOf } from "../../types";
import { databaseActions } from "../store/actions";
import { useDatabase } from "../store/useDatabase";
import { ListPicker } from "../ui/ListPicker";
import { Chosen } from "./Chosen";
import type { CellEditorProps } from "./types";

/** Links to rows of another database, or makes a new one there. */
export function RelationEditor({
  column,
  value,
  start,
  onSave,
  onClose,
}: CellEditorProps) {
  const other = useDatabase(column.databaseId ?? "");
  const chosen = (value ?? []) as string[];
  if (!other)
    return (
      <p className="b-db-quiet w-64 p-3">
        You cannot see the database this is linked to.
      </p>
    );
  const set = (ids: string[]) => {
    onSave(ids.length ? ids : null);
    if (column.one) onClose("down");
  };
  const add = (id: string) => set(column.one ? [id] : [...chosen, id]);
  const linked = other.rows.filter((r) => chosen.includes(r.id));
  return (
    <ListPicker
      label={column.name}
      placeholder={linked.length ? "" : `Find in ${titleOf(other.file)}`}
      start={start}
      items={other.rows.map((r) => ({
        id: r.id,
        text: titleOf(r),
        look: (
          <>
            <FileIcon file={r} className="h-4 w-4 text-sm" />
            <span className="truncate">{titleOf(r)}</span>
          </>
        ),
      }))}
      chosen={chosen}
      onPick={(id) =>
        chosen.includes(id) ? set(chosen.filter((c) => c !== id)) : add(id)
      }
      create={
        canDo(other.file, "editor")
          ? {
              look: (title) => (
                <span className="truncate font-medium">{title}</span>
              ),
              run: (title) => {
                const { ids } = databaseActions.addRows(other.file.id, [
                  { title },
                ]);
                add(ids[0]);
              },
            }
          : undefined
      }
      onEmptyBackspace={() => chosen.length && set(chosen.slice(0, -1))}
      onTab={(back) => onClose(back ? "left" : "right")}
      empty="No row by that name"
    >
      {linked.map((r) => (
        <Chosen
          key={r.id}
          name={titleOf(r)}
          onRemove={() => set(chosen.filter((c) => c !== r.id))}
        >
          <span className="b-db-linked">
            <FaIcon name="forward" className="h-3 w-3" />
            <span className="truncate">{titleOf(r)}</span>
          </span>
        </Chosen>
      ))}
    </ListPicker>
  );
}
