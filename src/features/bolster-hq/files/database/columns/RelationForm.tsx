import { useState } from "react";
import { isListed } from "../../drive/tree";
import { FileIcon } from "../../FileIcon";
import { titleOf } from "../../types";
import { useFiles } from "../../useFiles";
import { type Change, newId } from "../model";
import { useDatabase } from "../store/useDatabase";
import { ListPicker } from "../ui/ListPicker";
import { Switch } from "../ui/Switch";

/** Which database a new relation is to. Asked first, because without one there is
    nothing to choose in its cells. */
export function RelationForm({
  databaseId,
  before = null,
  view,
  onAdd,
}: {
  databaseId: string;
  before?: string | null;
  view?: string;
  onAdd: (change: Extract<Change, { do: "column.add" }>) => void;
}) {
  const files = useFiles((s) => s.files);
  const own = useDatabase(databaseId);
  const [to, setTo] = useState<string | null>(null);
  const [isBoth, setBoth] = useState(false);
  const target = to ? files[to] : undefined;

  if (!target)
    return (
      <ListPicker
        label="Database"
        placeholder="Link to which database?"
        items={Object.values(files)
          .filter(
            (f) => f.kind === "database" && isListed(files, f, databaseId),
          )
          .sort((a, b) => titleOf(a).localeCompare(titleOf(b)))
          .map((f) => ({
            id: f.id,
            text: titleOf(f),
            look: (
              <>
                <FileIcon file={f} />
                <span className="truncate">{titleOf(f)}</span>
                {f.id === databaseId && (
                  <span className="b-db-quiet shrink-0">This one</span>
                )}
              </>
            ),
          }))}
        onPick={setTo}
        empty="No database by that name"
      />
    );
  return (
    <div className="p-1">
      <p className="px-2 py-1.5">
        Each row can link to rows of{" "}
        <span className="font-medium">{titleOf(target)}</span>.
      </p>
      {target.id !== databaseId && (
        <Switch
          label="Show the links there too"
          on={isBoth}
          onChange={setBoth}
        />
      )}
      <button
        type="button"
        className="b-btn b-btn-primary mt-1.5 w-full"
        onClick={() =>
          onAdd({
            do: "column.add",
            column: {
              id: newId(),
              name: titleOf(target),
              type: "relation",
              databaseId: target.id,
            },
            before,
            view,
            ...(isBoth && own && { both: titleOf(own.file) }),
          })
        }
      >
        Add column
      </button>
    </div>
  );
}
