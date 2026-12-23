import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import type { HqFile } from "../../types";
import type { Find, World } from "../model";

/** Finds people and rows by what they are called, for text that is pasted or comes from
    a file. The server has the same for agents, see load.mjs. */
export function finder(
  /** Left out for a database that does not exist yet, which is linked to nothing. */
  world: World<HqFile> | null,
  today: string,
  dayFirst?: boolean,
): Find {
  const { people, currentUserId } = useBolsterHqStore.getState();
  const same = (a: string | undefined, word: string) =>
    a?.toLowerCase() === word;
  return {
    today,
    dayFirst,
    person(name) {
      const word = name.trim().toLowerCase().replace(/^@/, "");
      if (word === "me") return currentUserId;
      const found = people.find(
        (p) =>
          same(p.name, word) ||
          same(p.handle, `@${word}`) ||
          same(p.email, word),
      );
      return found?.id ?? null;
    },
    row(databaseId, name) {
      const word = name.trim().toLowerCase();
      for (const row of world?.rowsById(databaseId).values() ?? [])
        if (same(row.title, word)) return row.id;
      return null;
    },
  };
}
