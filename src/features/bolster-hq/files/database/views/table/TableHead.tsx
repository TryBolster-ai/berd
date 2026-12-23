import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import { NewColumn } from "../../columns/NewColumn";
import { Tick } from "../../cells/looks";
import { Anchored } from "../../ui/Anchored";
import { useViewHere } from "../../ViewContext";
import { isCheck, isHead, isRow } from "./roles";
import { HeadCell } from "./HeadCell";

/** The names of the columns, which stay in sight, and a place to add one. */
export function TableHead({
  allPicked,
  onPickAll,
}: {
  allPicked: boolean;
  onPickAll: () => void;
}) {
  const { databaseId, columns, world, view, readOnly } = useViewHere();
  const add = useRef<HTMLButtonElement>(null);
  const [isAdding, setAdding] = useState(false);
  const count = columns.length;
  const stopAdding = () => {
    setAdding(false);
    // For the next column, and so that the keyboard is not lost.
    add.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    // The new column pushes the button, and what is open beside it, off the screen.
    if (isAdding && count)
      add.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [isAdding, count]);
  return (
    <div {...isRow(1)} data-list="" className="b-db-heads">
      <div className="b-db-gutter" {...isHead()}>
        {!readOnly && (
          <button
            type="button"
            {...isCheck(allPicked)}
            aria-label="Select all rows"
            tabIndex={-1}
            className="b-db-pick"
            onClick={onPickAll}
          >
            <Tick on={allPicked} />
          </button>
        )}
      </div>
      {columns.map((column, i) => (
        <HeadCell key={column.id} column={column} at={i} />
      ))}
      {!readOnly && (
        <button
          ref={add}
          type="button"
          className="b-db-add-column"
          aria-label="Add a column"
          onClick={() => setAdding(true)}
        >
          <FaIcon name="plus" className="h-3.5 w-3.5" />
        </button>
      )}
      {isAdding && (
        <Anchored
          at={add.current}
          align="end"
          label="New column"
          onClose={stopAdding}
        >
          <NewColumn
            databaseId={databaseId}
            world={world}
            view={view}
            onClose={stopAdding}
          />
        </Anchored>
      )}
    </div>
  );
}
