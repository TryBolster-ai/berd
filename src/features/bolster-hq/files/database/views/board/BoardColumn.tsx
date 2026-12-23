import { useState } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import type { HqFile } from "../../../types";
import { DropMenu, type MenuEntry } from "../../../ui/Menu";
import type { RowGroup } from "../../model";
import { databaseActions } from "../../store/actions";
import { useViewHere, type ViewHere } from "../../ViewContext";
import { Card } from "../cards/Card";
import { GroupName, groupColumn, groupWords } from "../GroupName";
import { groupEntries } from "../HiddenGroups";
import { dragCard } from "./dragCards";

/** One group can have thousands of cards, of which nobody looks at all. */
const MOST = 40;

/** One group of a board from top to bottom. */
export function BoardColumn({ group }: { group: RowGroup<HqFile> }) {
  const here = useViewHere();
  const [most, setMost] = useState(MOST);
  const { key, rows } = group;
  const words = groupWords(here, key);
  const add = (before: string | null) => {
    const id = here.addRow({ group: key, before });
    if (id) here.openRow(id);
  };
  return (
    <section
      className="b-db-board-group"
      data-board-group={key}
      aria-label={`${words}, ${rows.length}`}
    >
      <header className="b-db-board-head">
        <GroupName here={here} name={key} />
        <span className="b-db-quiet text-xs">{rows.length}</span>
        {!here.readOnly && (
          <span className="b-db-board-tools">
            <DropMenu
              entries={[...moves(here, key), ...groupEntries(here, key)]}
            >
              <button
                type="button"
                className="b-tool"
                aria-label={`More for ${words}`}
              >
                <FaIcon name="ellipsis" className="h-3.5 w-3.5" />
              </button>
            </DropMenu>
            <button
              type="button"
              className="b-tool"
              aria-label={`Add a card to ${words}`}
              onClick={() => add(rows[0]?.id ?? null)}
            >
              <FaIcon name="plus" className="h-3.5 w-3.5" />
            </button>
          </span>
        )}
      </header>
      {rows.slice(0, most).map((row) => (
        <Card
          key={row.id}
          row={row}
          group={key}
          onPointerDown={(e) => dragCard(e, here, row, key)}
        />
      ))}
      {rows.length > most && (
        <button
          type="button"
          className="b-db-line b-db-quiet"
          onClick={() => setMost((n) => n * 3)}
        >
          Show {rows.length - most} more
        </button>
      )}
      {!here.readOnly && (
        <button
          type="button"
          className="b-db-line b-db-quiet"
          onClick={() => add(null)}
        >
          <FaIcon name="plus" className="h-3 w-3" />
          New
        </button>
      )}
    </section>
  );
}

/** Groups that are options stand in the order of the options. */
function moves(here: ViewHere, key: string): MenuEntry[] {
  const column = groupColumn(here);
  const options = column?.options ?? [];
  const at = options.findIndex((o) => o.id === key);
  if (!column || at < 0) return [];
  const move = (before: string | null) =>
    void databaseActions.change(here.databaseId, {
      do: "option.move",
      column: column.id,
      id: key,
      before,
    });
  return [
    {
      label: "Move left",
      icon: "arrowLeft",
      disabled: at === 0,
      onSelect: () => move(options[at - 1].id),
    },
    {
      label: "Move right",
      icon: "arrowRight",
      disabled: at === options.length - 1,
      onSelect: () => move(options[at + 2]?.id ?? null),
    },
  ];
}
