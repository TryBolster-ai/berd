import { mineActions, viewKey } from "../store/mine";
import { useViewHere } from "../ViewContext";

/** What a view says when it shows no rows, and why. Whoever can add the first one has
    the "New" of the view right there, which says enough. */
export function NothingHere() {
  const { database, view, databaseId, readOnly, searching } = useViewHere();
  const isFiltered = database.rows.length > 0;
  if (!isFiltered && !searching && !readOnly) return null;
  return (
    <div className="b-db-empty">
      <p>
        {searching
          ? "Nothing found"
          : isFiltered
            ? "No rows fit this filter"
            : "Nothing here yet"}
      </p>
      {isFiltered && !searching && (
        <button
          type="button"
          className="b-btn b-btn-ghost min-h-7! px-2!"
          onClick={() =>
            mineActions.draft(viewKey(databaseId, view.id), { filter: null })
          }
        >
          Show all {database.rows.length}
        </button>
      )}
    </div>
  );
}
