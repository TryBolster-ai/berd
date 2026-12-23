import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* Some browsers refuse in a private window. Then nothing is kept. */
const attempt = <T>(work: () => T, otherwise: T) => {
  try {
    return work();
  } catch {
    return otherwise;
  }
};

/**
 * Short texts that stay on this device when HQ is closed, by an id. Each person who
 * signs in here has their own.
 *
 * @param what they are, for a name of their own among everything that is kept
 */
export function onDevice(what: string) {
  const keyOf = (id: string) =>
    `hq-${what}:${useBolsterHqStore.getState().currentUserId}:${id}`;
  return {
    set: (id: string, text: string) =>
      attempt(() => localStorage.setItem(keyOf(id), text), undefined),
    get: (id: string) => attempt(() => localStorage.getItem(keyOf(id)), null),
    remove: (id: string) =>
      attempt(() => localStorage.removeItem(keyOf(id)), undefined),
    /** The ids of all of them. */
    list: () =>
      attempt(() => {
        const start = keyOf("");
        return Object.keys(localStorage)
          .filter((key) => key.startsWith(start))
          .map((key) => key.slice(start.length));
      }, []),
  };
}
