import crypto from "node:crypto";

/**
 * The id of something for the same request each time it is made.
 *
 * When a connection breaks, a browser cannot know whether what it sent arrived, so it
 * sends it again with the same key. With an id made from that key HQ sees that the thing
 * is there already, also after a server died in the middle of it.
 *
 * @param key from the browser, with who sent it in front, so that nobody can reach
 *   something of someone else. Without one there is no such id, and the caller makes
 *   another each time
 * @param part which of the things in the request it is
 */
export const onceId = (kind, key, part = "") =>
  key
    ? `${kind}-${crypto.createHash("sha256").update(`${key}\n${part}`).digest("hex").slice(0, 36)}`
    : undefined;
