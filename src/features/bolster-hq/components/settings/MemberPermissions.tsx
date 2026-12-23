import { PERMISSION_LABELS, useMay } from "../../lib/permissions";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqPermission, HqPerson } from "../../types";

const ALL = Object.keys(PERMISSION_LABELS) as HqPermission[];

/* What one person may do for the whole company. Only admins can change it, and
   the server refuses to leave a company without one. An admin has the others as
   well, so those are shown on and cannot be turned off separately. */
export function MemberPermissions({ person }: { person: HqPerson }) {
  const mayChange = useMay("admin");
  const setPermission = useBolsterHqStore((s) => s.setPermission);
  const has = person.permissions ?? [];
  const isAdmin = has.includes("admin");
  return (
    <fieldset className="flex flex-wrap gap-1.5 pt-2">
      <legend className="sr-only">What {person.name} may do</legend>
      {ALL.map((p) => {
        const on = isAdmin || has.includes(p);
        if (!mayChange && !on) return null;
        const { name, help } = PERMISSION_LABELS[p];
        return (
          <button
            key={p}
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`${name} for ${person.name}`}
            title={help}
            disabled={!mayChange || (isAdmin && p !== "admin")}
            onClick={() => setPermission(person.id, p, !on)}
            className="px-2 py-0.5 rounded-full text-xs disabled:cursor-default"
            style={{
              border: "1px solid var(--b-line-card)",
              background: on ? "var(--b-cement-200)" : "transparent",
              color: on ? "var(--b-pitch)" : "var(--b-pitch-500)",
            }}
          >
            {name}
          </button>
        );
      })}
    </fieldset>
  );
}
