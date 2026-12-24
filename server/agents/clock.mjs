/* A model does not know what day it is, and the server is in another time zone than the
   people. So times are those of the person who asks. */

/** One that this computer knows. A browser could send anything. */
export function zoneOr(zone, otherwise = "UTC") {
  if (typeof zone !== "string") return otherwise;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
    }).resolvedOptions().timeZone;
  } catch {
    return otherwise;
  }
}

const inZone = (options) => (at, zone) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: zoneOr(zone) })
    .format(new Date(at))
    // Newer versions of Node put a narrow space before AM.
    .replace(/\u202f/g, " ");

/** "Thursday, December 24, 2026 at 10:03 AM" */
export const longTime = inZone({ dateStyle: "full", timeStyle: "short" });
/** "Dec 24, 10:03 AM" */
export const shortTime = inZone({
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
/** "10:03 AM", as it stands beside a message. */
export const clockTime = inZone({ hour: "numeric", minute: "2-digit" });
