/** An address that has worked this long and then fails has ended. One that fails sooner
    leads to something the browser cannot play. */
const WORKED_MS = 10_000;

/**
 * Whether a player stopped because its address no longer works: the connection was cut,
 * HQ was restarted, or it was open for half a day. A new address helps then.
 *
 * @param isLost the player says itself that the connection ended
 * @param since when it got its address
 */
export const addressEnded = (isLost: boolean, since: number) =>
  isLost || Date.now() - since > WORKED_MS;
