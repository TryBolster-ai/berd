import { useMemo } from "react";
import { MiniPersonAvatar } from "../../components/DollArtwork";
import { FaIcon } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqPerson } from "../../types";
import { colorOf } from "../screen/presence";
import { STAND_INS } from "../templates/standIns";

/** Owns documents that came from a company brain. See server/files/brain.mjs. */
export const HQ_ITSELF = "hq";

export interface Names {
  me: string;
  people: HqPerson[];
  find: (id: string) => HqPerson | undefined;
  /** Also for HQ itself, for people who left and for whoever uses a template. */
  nameOf: (id: string) => string;
}

export function useNames(): Names {
  const people = useBolsterHqStore((s) => s.people);
  const me = useBolsterHqStore((s) => s.currentUserId);
  return useMemo(() => {
    const byId = new Map(people.map((p) => [p.id, p]));
    return {
      me,
      people,
      find: (id) => byId.get(id),
      nameOf: (id) =>
        byId.get(id)?.name ??
        { [HQ_ITSELF]: "HQ", [STAND_INS.me.id]: STAND_INS.me.name }[id] ??
        "Someone who left",
    };
  }, [people, me]);
}

/** "Ana", "Ana and Ben" or "Ana, Ben and Cleo". */
export const listOf = (words: string[], last = "and") =>
  words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`;

/** Someone's face. With `ring` in the colour of what they wrote. */
export function Face({
  id,
  size = 24,
  ring = false,
}: {
  id: string;
  size?: number;
  ring?: boolean;
}) {
  const person = useBolsterHqStore((s) => s.people.find((p) => p.id === id));
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 rounded-full"
      style={
        ring ? { boxShadow: `0 0 0 1.5px ${colorOf(id)}`, margin: 1.5 } : {}
      }
    >
      {person ? (
        <MiniPersonAvatar person={person} size={size} showOnlineDot={false} />
      ) : (
        <span
          className="inline-grid place-items-center rounded-full"
          style={{
            width: size,
            height: size,
            background: "var(--b-cement-200)",
            color: "var(--b-pitch-600)",
          }}
        >
          <FaIcon
            name={id === HQ_ITSELF ? "brain" : "user"}
            className="w-3 h-3"
          />
        </span>
      )}
    </span>
  );
}

/** Several faces, over each other. */
export function Faces({
  ids,
  size = 20,
  ring = false,
}: {
  ids: string[];
  size?: number;
  ring?: boolean;
}) {
  return (
    <span className="inline-flex shrink-0 -space-x-1.5">
      {ids.slice(0, 4).map((id) => (
        <Face key={id} id={id} size={size} ring={ring} />
      ))}
    </span>
  );
}
