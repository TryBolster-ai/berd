import { Face, useNames } from "../../panels/people";
import { ListPicker } from "../ui/ListPicker";
import { Chosen } from "./Chosen";
import type { CellEditorProps } from "./types";

/** Chooses people. Whoever looks comes first, because people most often choose
    themselves. */
export function PeopleEditor({
  column,
  value,
  start,
  onSave,
  onClose,
}: CellEditorProps) {
  const { people, me, nameOf } = useNames();
  const chosen = (value ?? []) as string[];
  const set = (ids: string[]) => {
    onSave(ids.length ? ids : null);
    if (column.one) onClose("down");
  };
  const sorted = [...people].sort(
    (a, b) =>
      Number(b.id === me) - Number(a.id === me) || a.name.localeCompare(b.name),
  );
  return (
    <ListPicker
      label={column.name}
      placeholder={chosen.length ? "" : "Find someone"}
      start={start}
      items={sorted.map((p) => ({
        id: p.id,
        text: p.name,
        look: (
          <>
            <Face id={p.id} size={20} />
            <span className="truncate">{p.name}</span>
            {p.id === me && <span className="b-db-quiet">You</span>}
          </>
        ),
      }))}
      chosen={chosen}
      onPick={(id) => {
        const rest = chosen.filter((c) => c !== id);
        set(
          rest.length < chosen.length
            ? rest
            : column.one
              ? [id]
              : [...chosen, id],
        );
      }}
      onEmptyBackspace={() => chosen.length && set(chosen.slice(0, -1))}
      onTab={(back) => onClose(back ? "left" : "right")}
      empty="Nobody by that name"
    >
      {chosen.map((id) => (
        <Chosen
          key={id}
          name={nameOf(id)}
          onRemove={() => set(chosen.filter((c) => c !== id))}
        >
          <span className="b-db-linked">
            <Face id={id} size={16} />
            <span className="truncate">{nameOf(id)}</span>
          </span>
        </Chosen>
      ))}
    </ListPicker>
  );
}
