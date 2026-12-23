import { useRef, useState } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import { RightClickMenu } from "../../../ui/Menu";
import { startDrag } from "../../ui/drag";
import { useViewHere } from "../../ViewContext";
import { Card } from "../cards/Card";
import { useCards } from "../cards/useCards";
import { moveRows } from "../moveRows";
import { NothingHere } from "../NothingHere";
import "../cards/cards.css";

/** A thousand cards with pictures at once would be slow. */
const MOST = 60;

/** Rows as cards with a picture on top. */
export function GalleryView() {
  const here = useViewHere();
  const { rows, view, readOnly, addRow, openRow } = here;
  const list = useRef<HTMLDivElement>(null);
  const [most, setMost] = useState(MOST);
  const { entries, handlers } = useCards();
  return (
    <>
      <RightClickMenu entries={entries}>
        <div
          ref={list}
          className={`b-db-gallery is-${view.size}`}
          data-cards="list"
          {...handlers}
        >
          {rows.slice(0, most).map((row) => (
            <Card
              key={row.id}
              row={row}
              onPointerDown={(e) => {
                if (readOnly) return;
                startDrag<string | null>(e, {
                  look: e.currentTarget,
                  landing: (x, y) => placeIn(list.current, x, y),
                  onDrop: (before) =>
                    before !== row.id && moveRows(here, [row], { before }),
                });
              }}
            />
          ))}
          {!readOnly && (
            <button
              type="button"
              className="b-db-card-new"
              onClick={() => {
                const id = addRow();
                if (id) openRow(id);
              }}
            >
              <FaIcon name="plus" className="h-3 w-3" />
              New
            </button>
          )}
        </div>
      </RightClickMenu>
      {rows.length === 0 && <NothingHere />}
      {rows.length > most && (
        <button
          type="button"
          className="b-db-line b-db-quiet mx-auto mb-10"
          onClick={() => setMost((n) => n * 3)}
        >
          Show {rows.length - most} more
        </button>
      )}
    </>
  );
}

/** Cards stand in lines, so the one to land in front of is the first that is not
    before the pointer, read like text. */
function placeIn(list: HTMLElement | null, x: number, y: number) {
  const cards = [...(list?.querySelectorAll<HTMLElement>("[data-item]") ?? [])];
  const boxes = cards.map((c) => c.getBoundingClientRect());
  const at = boxes.findIndex(
    (b) => y < b.top || (y < b.bottom && x < b.left + b.width / 2),
  );
  const box = boxes[at < 0 ? boxes.length - 1 : at];
  if (!box) return null;
  return {
    spot: at < 0 ? null : (cards[at].dataset.item ?? null),
    mark: {
      left: at < 0 ? box.right + 5 : box.left - 9,
      top: box.top,
      width: 3,
      height: box.height,
    },
  };
}
