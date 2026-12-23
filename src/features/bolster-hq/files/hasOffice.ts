import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* Asked when HQ starts, so it is kept apart from the editors: those are only downloaded
   when somebody opens a file. */

/**
 * Whether this server has the editors for documents, spreadsheets and slides.
 *
 * A server can do without them, or cannot be reached at their address, see
 * server/office.mjs. Then nobody is offered to make a new document that they could not
 * write in. Those that are there can still be downloaded, shared and commented on.
 */
export const useOffice = create(() => ({
  // Until the server has answered, as nearly every one has them.
  isThere: true,
}));

/** Where the editors are, or null when this server has none. */
export const officeAddress = async () =>
  (
    await callHqServer<{ address: string | null }>(
      "GET",
      "/api/v1/files/office",
      undefined,
      useBolsterHqStore.getState().controlPlaneUrl,
    )
  ).address;

/** Asks the server. When it does not answer, nothing changes. */
export async function findOffice() {
  const address = await officeAddress();
  useOffice.setState({ isThere: address !== null });
}
