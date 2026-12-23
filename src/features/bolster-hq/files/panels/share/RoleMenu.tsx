import { FaIcon } from "../../../components/FaIcon";
import type { FileRole, GivenRole } from "../../types";
import { DropMenu, type MenuEntry } from "../../ui/Menu";
import { isMore } from "./audience";
import { GIVEN, ROLE_WORDS } from "./words";

/** Chooses what someone may do. Roles they have anyway, from a folder, cannot be
    taken away here, so those are off. */
export function RoleMenu({
  label,
  role,
  least = null,
  more = [],
  onChange,
}: {
  /** Whose role it is, for screen readers. */
  label: string;
  role: FileRole;
  least?: FileRole | null;
  more?: MenuEntry[];
  onChange: (role: GivenRole) => void;
}) {
  return (
    <DropMenu
      entries={[
        ...GIVEN.map((r) => ({
          label: ROLE_WORDS[r],
          checked: r === role,
          disabled: isMore(least, r),
          onSelect: () => r !== role && onChange(r),
        })),
        ...(more.length > 0 ? ["line" as const, ...more] : []),
      ]}
    >
      <button
        type="button"
        aria-label={`${label}: ${ROLE_WORDS[role]}`}
        className="b-btn b-btn-ghost px-2 shrink-0"
      >
        {ROLE_WORDS[role]}
        <FaIcon name="chevronDown" className="w-2.5 h-2.5" />
      </button>
    </DropMenu>
  );
}
