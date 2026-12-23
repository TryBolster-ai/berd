import {
  type CellValue,
  newId,
  nextColor,
  type Option,
  type StatusGroup,
} from "../model";
import { ListPicker } from "../ui/ListPicker";
import { Pill } from "../ui/Pill";
import { Chosen } from "./Chosen";
import { OptionMenu } from "./OptionMenu";
import type { CellEditorProps } from "./types";

export const GROUP_NAMES: Record<StatusGroup, string> = {
  todo: "To do",
  doing: "In progress",
  done: "Done",
};

/** Chooses one option or several, makes new ones by typing them, and changes what they
    are called and look like. */
export function OptionsEditor({
  databaseId,
  column,
  value,
  start,
  onSave,
  onClose,
}: CellEditorProps) {
  const options = column.options ?? [];
  const many = column.type === "multi";
  const chosen = ([value ?? []].flat() as string[]).filter((id) =>
    options.some((o) => o.id === id),
  );
  const set = (ids: string[], made?: Option[]) => {
    const next: CellValue = many ? ids : (ids.at(-1) ?? null);
    onSave(many && ids.length === 0 ? null : next, made);
    if (!many) onClose("down");
  };
  const draft = (name: string): Option => ({
    id: newId(),
    name,
    color: nextColor(options),
    ...(column.type === "status" && { group: "todo" as const }),
  });
  const sorted =
    column.type === "status"
      ? (["todo", "doing", "done"] as const).flatMap((g) =>
          options.filter((o) => o.group === g),
        )
      : options;

  return (
    <ListPicker
      label={column.name}
      placeholder={chosen.length ? "" : "Search or type a new one"}
      start={start}
      items={sorted.map((o) => ({
        id: o.id,
        text: o.name,
        look: <Pill option={o} />,
        section: o.group && GROUP_NAMES[o.group],
      }))}
      chosen={chosen}
      onPick={(id) =>
        set(
          chosen.includes(id)
            ? chosen.filter((c) => c !== id)
            : many
              ? [...chosen, id]
              : [id],
        )
      }
      create={{
        look: (name) => <Pill option={{ ...draft(name), name }} />,
        run: (name) => {
          const made = draft(name);
          set(many ? [...chosen, made.id] : [made.id], [made]);
        },
      }}
      onEmptyBackspace={() => chosen.length && set(chosen.slice(0, -1))}
      onTab={(back) => onClose(back ? "left" : "right")}
      empty="No options yet. Type one to add it."
      extra={(id) => {
        const option = options.find((o) => o.id === id);
        return (
          option && (
            <OptionMenu
              databaseId={databaseId}
              column={column}
              option={option}
            />
          )
        );
      }}
    >
      {options
        .filter((o) => chosen.includes(o.id))
        .map((o) => (
          <Chosen
            key={o.id}
            name={o.name}
            onRemove={() => set(chosen.filter((c) => c !== o.id))}
          >
            <Pill option={o} />
          </Chosen>
        ))}
    </ListPicker>
  );
}
