import { FaIcon } from "../../../../components/FaIcon";
import { type MenuEntry, RightClickMenu } from "../../../ui/Menu";
import { useViewHere } from "../../ViewContext";
import { useCards } from "../cards/useCards";
import { groupColumn, groupWords } from "../GroupName";
import { HiddenGroups } from "../HiddenGroups";
import { moveRows } from "../moveRows";
import { AddGroup } from "./AddGroup";
import { BoardColumn } from "./BoardColumn";
import { NeedsColumn } from "../NeedsColumn";
import "../cards/cards.css";
import "./board.css";

/** Cards in groups side by side. A card that is dragged to another group takes its
    value. */
export function BoardView() {
  const here = useViewHere();
  const { groups, rows, readOnly, view } = here;
  const { entries, handlers } = useCards((id, from): MenuEntry[] => [
    {
      label: "Move to",
      icon: "arrowRight",
      items: groups
        ?.filter((g) => g.key !== from)
        .map((g) => ({
          label: groupWords(here, g.key),
          onSelect: () =>
            moveRows(
              here,
              rows.filter((r) => r.id === id).slice(0, 1),
              { group: g.key, before: null },
              from,
            ),
        })),
    },
    "line",
  ]);
  if (!groups)
    return (
      <NeedsColumn
        type="status"
        text="A board needs a column to put cards in groups by."
        label="Add a status"
        set={(group) => ({ group: { column: group, hidden: [] } })}
      />
    );
  return (
    <RightClickMenu entries={entries}>
      <div
        className={`b-db-board is-${view.size}`}
        data-board=""
        data-cards="board"
        {...handlers}
      >
        {groups.map((group) => (
          <BoardColumn key={group.key} group={group} />
        ))}
        <div className="flex shrink-0 items-start gap-1 pt-2">
          {!readOnly && groupColumn(here)?.options && <AddGroup />}
          <HiddenGroups />
        </div>
        {rows.length === 0 && here.searching && (
          <p className="b-db-empty">
            <FaIcon name="search" className="h-3.5 w-3.5" />
            Nothing found
          </p>
        )}
      </div>
    </RightClickMenu>
  );
}
