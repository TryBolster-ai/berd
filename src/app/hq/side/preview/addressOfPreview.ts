/** Where the app of each change runs, by the id of the change. It is only read when somebody
    presses a link, so that a link to it leads to Preview. */
const addresses = new Map<string, string>();

export const addressOfPreview = (changeId: string) => addresses.get(changeId);

/** @returns what forgets it again */
export function runsAt(changeId: string, url: string): () => void {
  addresses.set(changeId, url);
  return () => void addresses.delete(changeId);
}
