import type { ReactNode } from "react";
import type { FaIconName } from "../../components/FaIcon";
import { makeNew } from "../drive/actions";
import type { NewFileKind } from "../types";
import { DropMenu, type MenuEntry } from "../ui/Menu";

const entry = (
  label: string,
  icon: FaIconName,
  kind: NewFileKind,
): MenuEntry => ({
  label,
  icon,
  onSelect: () => void makeNew(kind, { parentId: null }, { template: true }),
});

/** Makes an empty one and opens it, to write like any other page. */
export function NewTemplate({ children }: { children: ReactNode }) {
  return (
    <DropMenu
      entries={[
        entry("Page", "fileText", "page"),
        entry("Database", "table", "database"),
      ]}
    >
      {children}
    </DropMenu>
  );
}
