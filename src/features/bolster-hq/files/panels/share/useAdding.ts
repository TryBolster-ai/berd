import { useState } from "react";
import type { GivenRole, ShareChange } from "../../types";

/**
 * Who was chosen to be added, and what they may do.
 *
 * The dialog holds it and not the field, as "Done" adds them too. It only closed the
 * dialog, and whoever had been chosen but not added was left out without a word. The
 * cross and Escape still leave them out.
 */
export function useAdding(
  onAdd: (people: NonNullable<ShareChange["people"]>) => void,
) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [role, setRole] = useState<GivenRole>("editor");
  const add = () => {
    if (chosen.length === 0) return;
    onAdd(Object.fromEntries(chosen.map((id) => [id, role])));
    setChosen([]);
  };
  return { chosen, setChosen, role, setRole, add };
}

export type Adding = ReturnType<typeof useAdding>;
