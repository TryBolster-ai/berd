import { Face, useNames } from "../../panels/people";
import { STAND_INS } from "../../templates/standIns";
import { useInTemplate } from "../../templates/useInTemplate";
import { ListPicker, type PickItem } from "../ui/ListPicker";
import { Chosen } from "./Chosen";
import type { CellEditorProps } from "./types";

const { me: whoeverUses } = STAND_INS;
const WHOEVER_USES: PickItem = {
  id: whoeverUses.id,
  text: whoeverUses.name,
  look: (
    <>
      <Face id={whoeverUses.id} size={20} />
      <span className="truncate">{whoeverUses.name}</span>
      <span className="b-db-quiet truncate">{whoeverUses.about}</span>
    </>
  ),
};

/** Chooses people. Whoever looks comes first, because people most often choose
    themselves. In a template that is whoever uses it. */
export function PeopleEditor({
  column,
  row,
  value,
  start,
  onSave,
  onClose,
}: CellEditorProps) {
  const { people, me, nameOf } = useNames();
  const inTemplate = useInTemplate(row);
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
      items={[
        ...(inTemplate ? [WHOEVER_USES] : []),
        ...sorted.map((p) => ({
          id: p.id,
          text: p.name,
          look: (
            <>
              <Face id={p.id} size={20} />
              <span className="truncate">{p.name}</span>
              {p.id === me && <span className="b-db-quiet">You</span>}
            </>
          ),
        })),
      ]}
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
