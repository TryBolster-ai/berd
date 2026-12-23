import { create } from "zustand";
import { officeAddress } from "./officeApi";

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

/** Asks the server. When it does not answer, nothing changes. */
export async function findOffice() {
  const address = await officeAddress();
  useOffice.setState({ isThere: address !== null });
}
