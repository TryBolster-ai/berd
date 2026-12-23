import { useState } from "react";
import { OptionMenu } from "../cells/OptionMenu";
import { type Column, newId, nextColor } from "../model";
import { databaseActions } from "../store/actions";
import { Pill } from "../ui/Pill";
import { SortableList } from "../ui/SortableList";

/** The options of a column, in the order in which they are sorted and grouped. */
export function OptionList({
  databaseId,
  column,
}: {
  databaseId: string;
  column: Column;
}) {
  const [name, setName] = useState("");
  const options = column.options ?? [];
  const add = () => {
    const words = name.trim();
    if (!words) return;
    setName("");
    void databaseActions.change(databaseId, {
      do: "option.add",
      column: column.id,
      option: {
        id: newId(),
        name: words,
        color: nextColor(options),
        ...(column.type === "status" && { group: "todo" }),
      },
    });
  };
  return (
    <div>
      <p className="b-db-quiet px-2 pt-2 pb-1 text-xs">Options</p>
      <div className="max-h-56 overflow-y-auto b-scroll">
        <SortableList
          items={options}
          nameOf={(o) => o.name}
          onMove={(id, before) =>
            void databaseActions.change(databaseId, {
              do: "option.move",
              column: column.id,
              id,
              before,
            })
          }
        >
          {(option) => (
            <div className="flex items-center gap-1 py-0.5 pr-1">
              <span className="min-w-0 flex-1">
                <Pill option={option} />
              </span>
              <OptionMenu
                databaseId={databaseId}
                column={column}
                option={option}
              />
            </div>
          )}
        </SortableList>
      </div>
      <input
        aria-label="New option"
        placeholder="Add an option"
        className="b-input mx-2 my-1 w-[calc(100%-1rem)] px-2 py-1"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          add();
        }}
      />
    </div>
  );
}
