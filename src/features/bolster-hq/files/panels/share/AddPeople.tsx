import { useRef, useState } from "react";
import type { GivenRole, HqFile, ShareChange } from "../../types";
import { useNames } from "../people";
import type { Member } from "./audience";
import { PersonPicker } from "./PersonPicker";
import { RoleMenu } from "./RoleMenu";

/** Adds one or more people with the same role. People who are on the list already
    are changed there. */
export function AddPeople({
  file,
  members,
  onAdd,
}: {
  file: HqFile;
  members: Member[];
  onAdd: (people: NonNullable<ShareChange["people"]>) => void;
}) {
  const { people } = useNames();
  const [chosen, setChosen] = useState<string[]>([]);
  const [role, setRole] = useState<GivenRole>("editor");
  const listed = new Set(members.map((m) => m.personId));
  const picker = useRef<HTMLDivElement>(null);
  const add = () => {
    onAdd(Object.fromEntries(chosen.map((id) => [id, role])));
    setChosen([]);
    // The button goes, and the next person may come after this one.
    picker.current?.querySelector("input")?.focus();
  };
  return (
    <div className="space-y-1.5">
      <div
        ref={picker}
        className="flex max-sm:flex-wrap items-start justify-end gap-1.5"
      >
        <PersonPicker
          people={people.filter((p) => !listed.has(p.id))}
          chosen={chosen}
          onChange={setChosen}
          onSubmit={add}
        />
        {chosen.length > 0 && (
          <span className="flex items-center gap-1.5 h-9.5">
            <RoleMenu label="For them" role={role} onChange={setRole} />
            <button type="button" className="b-btn b-btn-bolster" onClick={add}>
              Add
            </button>
          </span>
        )}
      </div>
      {chosen.length > 0 && file.everyone === "editor" && (
        <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
          Everyone can edit it already. People you add still can when it becomes
          private.
        </p>
      )}
    </div>
  );
}
