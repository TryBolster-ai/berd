import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { colorOf, tabId } from "../../screen/presence";
import type { LiveEntry, Me } from "./conversation";

/* Names and colours for the editors. The list only says which person it is. */

export const me = (): Me => {
  const { currentUserId, people } = useBolsterHqStore.getState();
  return {
    clientId: tabId,
    userId: currentUserId,
    name: people.find((p) => p.id === currentUserId)?.name ?? "You",
    color: colorOf(currentUserId),
  };
};

export function withName(entry: LiveEntry): LiveEntry {
  if (entry.kind !== "join") return entry;
  const { people } = useBolsterHqStore.getState();
  return {
    ...entry,
    name: people.find((p) => p.id === entry.userId)?.name ?? "Someone",
    color: colorOf(entry.userId),
  };
}
