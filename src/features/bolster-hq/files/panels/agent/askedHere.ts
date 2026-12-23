/* Which files this window asked the agent about. Kept by the browser for this window
   only, so it is still known after a reload and never in another window. */

const key = (fileId: string) => `hq-agent-asked:${fileId}`;

export const rememberAsked = (fileId: string) =>
  sessionStorage.setItem(key(fileId), "yes");
export const wasAskedHere = (fileId: string) =>
  sessionStorage.getItem(key(fileId)) !== null;
