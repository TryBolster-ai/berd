import { useState } from "react";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Badge, Btn, Choose, Switch } from "../ui";
import { removeDatabase } from "./removeDatabase";
import type { DbMember, HqDatabase } from "./types";
import { databaseApi } from "./useDatabases";

/** Who may see a database and run scripts on it. Only its owner changes that. */
export function AccessPane({ db }: { db: HqDatabase }) {
  const people = useBolsterHqStore((s) => s.people);
  const [pickedPerson, setPickedPerson] = useState<string | null>(null);
  const [pickedRole, setPickedRole] = useState<"viewer" | "editor">("viewer");
  const isOwner = db.role === "owner";

  const available = people
    .filter(
      (p) =>
        p.id !== db.ownerId && !db.members.some((m) => m.personId === p.id),
    )
    .map((p) => ({ value: p.id, label: p.name }));

  const addMember = async () => {
    if (!pickedPerson) return;
    const next: DbMember[] = [
      ...db.members,
      { personId: pickedPerson, role: pickedRole },
    ];
    await databaseApi.update(db.id, { members: next });
    setPickedPerson(null);
  };

  const removeMember = async (personId: string) => {
    await databaseApi.update(db.id, {
      members: db.members.filter((m) => m.personId !== personId),
    });
  };

  return (
    <div className="p-5 max-w-2xl space-y-5 overflow-y-auto h-full">
      <div className="b-card p-4 space-y-3">
        <Switch
          checked={db.visibility === "private"}
          disabled={!isOwner}
          onChange={(priv) =>
            void databaseApi.update(db.id, {
              visibility: priv ? "private" : "company",
            })
          }
          label="Private database (invite only)"
          description="Only the owner and people listed below can see this database in Stuff or run queries."
        />
      </div>

      {isOwner && (
        <div className="b-card p-4 space-y-3">
          <h2
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            People with access
          </h2>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-44">
              <Choose
                label="Person"
                placeholder="Add someone…"
                value={pickedPerson}
                options={available}
                onChange={setPickedPerson}
              />
            </div>
            <div className="w-36">
              <Choose
                label="Access"
                searchable={false}
                value={pickedRole}
                options={[
                  { value: "viewer", label: "Viewer (read-only)" },
                  { value: "editor", label: "Editor (scripts)" },
                ]}
                onChange={(v) => v && setPickedRole(v)}
              />
            </div>
            <Btn severity="bolster" disabled={!pickedPerson} action={addMember}>
              Add
            </Btn>
          </div>

          <ul className="divide-y divide-(--b-line-card) pt-2">
            {db.members.map((m) => {
              const person = people.find((p) => p.id === m.personId);
              return (
                <li
                  key={m.personId}
                  className="py-2 flex items-center justify-between gap-2 text-sm"
                >
                  <span style={{ color: "var(--b-pitch)" }}>
                    {person?.name ?? m.personId}
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge tone={m.role === "editor" ? "info" : "plain"}>
                      {m.role === "editor" ? "Editor" : "Viewer"}
                    </Badge>
                    <Btn
                      severity="tertiary-borderless"
                      size="xs"
                      icon="trash"
                      aria-label={`Remove ${person?.name ?? m.personId}`}
                      action={() => removeMember(m.personId)}
                    />
                  </div>
                </li>
              );
            })}
            {db.members.length === 0 && (
              <li
                className="py-2 text-xs"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Only you have access right now.
              </li>
            )}
          </ul>
        </div>
      )}

      {isOwner && (
        <div className="b-card p-4 flex items-center justify-between">
          <div>
            <p
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Remove connection
            </p>
            <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              Removes this connection from Bolster HQ. Your actual database is
              untouched.
            </p>
          </div>
          <Btn severity="danger" icon="trash" action={() => removeDatabase(db)}>
            Remove
          </Btn>
        </div>
      )}
    </div>
  );
}
