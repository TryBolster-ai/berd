import { type ColumnType, newId, type View } from "../model";
import { databaseActions } from "../store/actions";
import { TYPES } from "../ui/icons";
import { useViewHere } from "../ViewContext";

/** For a view that cannot show anything without a column of some type. */
export function NeedsColumn({
  type,
  text,
  label,
  set,
}: {
  type: ColumnType;
  text: string;
  /** What the button does. */
  label: string;
  /** What the view gets once the column is there. */
  set: (column: string) => Partial<View>;
}) {
  const { databaseId, view, readOnly } = useViewHere();
  return (
    <div className="b-db-empty">
      <p>{text}</p>
      {!readOnly && (
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={() => {
            const id = newId();
            void databaseActions.change(
              databaseId,
              {
                do: "column.add",
                column: { id, type, name: TYPES[type].name },
              },
              { do: "view.change", id: view.id, set: set(id) },
            );
          }}
        >
          {label}
        </button>
      )}
    </div>
  );
}
