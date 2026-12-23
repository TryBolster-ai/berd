import { useEffect, useMemo, useState } from "react";
import type { Suggested } from "../../../chat/editor";
import { searchMentions } from "../../../chat/mentions";
import type { HqPerson } from "../../../types";
import { fileApi } from "../../api";
import type { HqFile } from "../../types";
import { useNames } from "../people";
import { namedIn } from "./threads";

/* An @ inside a word is an email address, as in chat. */
const NAMING = /(?:^|[^\w@#/&.-])@([\w-]*)$/;

/** The name someone is typing after an @, up to where they are in the text. */
export function nameBeing(text: string, caret: number) {
  const found = NAMING.exec(text.slice(0, caret));
  return found && { query: found[1], from: caret - found[1].length - 1 };
}

/** Only people. An agent is asked in its own panel, not in a comment. */
export const suggestPeople = (query: string): Suggested[] =>
  searchMentions("@", query)
    .filter((t) => t.kind === "person")
    .slice(0, 8)
    .map((t) => ({
      key: t.token,
      label: t.name,
      detail: `${t.token} · ${t.detail}`,
      icon: t.kind,
      insert: { mention: t.token },
    }));

/** People named in a text who cannot open the file and so never hear of it. */
export function useShutOut(file: HqFile, text: string) {
  const { people, me } = useNames();
  const [allowed, setAllowed] = useState<string[] | null>(null);
  const isPrivate = file.everyone === null;
  const named = useMemo(
    () => (isPrivate ? namedIn(text, people).filter((id) => id !== me) : []),
    [isPrivate, text, people, me],
  );
  const asks = named.length > 0;
  // Again after the file changed, which sharing it does.
  useEffect(() => {
    if (!asks) return;
    let left = false;
    fileApi.people(file.id).then(
      (answer) => !left && setAllowed(answer.people.map((p) => p.personId)),
      // Only a hint. The server decides who is told.
      () => {},
    );
    return () => {
      left = true;
    };
  }, [asks, file]);
  return {
    shutOut: allowed
      ? named.filter((id) => !allowed.includes(id) && !isAdmin(people, id))
      : [],
    /** Once it is shared with them. */
    letIn: (ids: string[]) => setAllowed((now) => [...(now ?? []), ...ids]),
  };
}

export const isAdmin = (people: HqPerson[], id: string) =>
  Boolean(people.find((p) => p.id === id)?.permissions?.includes("admin"));
