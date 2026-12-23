import { FaIcon } from "../../../components/FaIcon";
import { DropMenu, type MenuEntry } from "../../ui/Menu";
import type { Group } from "../model";
import { databaseActions } from "../store/actions";
import { useViewHere, type ViewHere } from "../ViewContext";
import { groupWords } from "./GroupName";

export function setGroup(here: ViewHere, set: Partial<Group>) {
  const { group } = here.view;
  if (group)
    void databaseActions.change(here.databaseId, {
      do: "view.change",
      id: here.view.id,
      set: { group: { ...group, ...set } },
    });
}

/** What can be done with a whole group. */
export const groupEntries = (here: ViewHere, key: string): MenuEntry[] => [
  {
    label: "Hide this group",
    icon: "minus",
    onSelect: () =>
      setGroup(here, { hidden: [...(here.view.group?.hidden ?? []), key] }),
  },
];

/** Brings back groups that were hidden. */
export function HiddenGroups() {
  const here = useViewHere();
  const { hiddenGroups, readOnly } = here;
  if (hiddenGroups.length === 0 || readOnly) return null;
  return (
    <DropMenu
      align="start"
      entries={hiddenGroups.map((key) => ({
        label: groupWords(here, key),
        icon: "eye",
        onSelect: () =>
          setGroup(here, {
            hidden: here.view.group?.hidden.filter((k) => k !== key) ?? [],
          }),
      }))}
    >
      <button type="button" className="b-db-line b-db-quiet shrink-0">
        {hiddenGroups.length} hidden
        <FaIcon name="chevronDown" className="h-2.5 w-2.5" />
      </button>
    </DropMenu>
  );
}
