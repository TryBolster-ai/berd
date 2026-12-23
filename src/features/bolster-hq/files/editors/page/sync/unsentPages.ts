import { onDevice } from "../../../onDevice";

const unsent = onDevice("unsent");

/**
 * The pages in which this person wrote something on this device that HQ does not have
 * yet. The words themselves are in the copy on this device, and only opening that page
 * again used to send them. Whoever wrote on a train and closed HQ thought that the
 * others had it.
 */
export const unsentPages = {
  add: (fileId: string) => unsent.set(fileId, "1"),
  remove: unsent.remove,
  has: (fileId: string) => unsent.get(fileId) !== null,
  list: unsent.list,
};
