import { useState } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import { Popup } from "../../../ui/Menu";
import { newId, nextColor } from "../../model";
import { databaseActions } from "../../store/actions";
import { useViewHere } from "../../ViewContext";
import { groupColumn } from "../GroupName";

/** A new group is a new option of the column the board is grouped by. */
export function AddGroup() {
  const here = useViewHere();
  const column = groupColumn(here);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  if (!column) return null;
  return (
    <Popup
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button type="button" className="b-db-line b-db-quiet shrink-0">
          <FaIcon name="plus" className="h-3 w-3" />
          Group
        </button>
      }
    >
      <form
        className="flex w-60 gap-1.5 p-1"
        onSubmit={(e) => {
          e.preventDefault();
          const words = name.trim();
          if (!words) return;
          void databaseActions.change(here.databaseId, {
            do: "option.add",
            column: column.id,
            option: {
              id: newId(),
              name: words,
              color: nextColor(column.options ?? []),
              ...(column.type === "status" && { group: "doing" }),
            },
          });
          setName("");
          setOpen(false);
        }}
      >
        <input
          // biome-ignore lint/a11y/noAutofocus: it opened to type a name
          autoFocus
          aria-label="Name of the group"
          placeholder="Name"
          className="b-input min-w-0 flex-1 px-2 py-1"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="b-btn b-btn-secondary">
          Add
        </button>
      </form>
    </Popup>
  );
}
