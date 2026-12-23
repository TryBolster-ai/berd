import crypto from "node:crypto";
import { FileError } from "./errors.mjs";

/** Long enough to stop in the middle of a film and come back after a meeting. */
const LASTS_MS = 12 * 60 * 60 * 1000;
/** In one answer. A player asks for the next part by itself, and the server never has
    more than this of a video in memory for one person. */
const PART = 4 * 1024 * 1024;

/**
 * Lets the browser's own player fetch video and sound piece by piece, so that it
 * starts at once and can skip ahead.
 *
 * A player asks by itself, without the person's sign-in. It gets an address of its own
 * for one file, which stops working after a while. Whether that person may still open
 * the file is asked again for every part. The addresses are forgotten when the server
 * starts again, and the browser then asks for a new one.
 */
export function createPlaying({ lookup, versions, blobs, clock = Date.now }) {
  const tickets = new Map();

  const tidy = () => {
    for (const [key, { until }] of tickets)
      if (until <= clock()) tickets.delete(key);
  };

  const versionOf = async ({ userId, fileId, versionId }) => {
    const { file } = await lookup.open(
      userId,
      fileId,
      versionId ? "editor" : "viewer",
      { inTrash: true },
    );
    if (!["video", "audio"].includes(file.kind))
      throw new FileError("Only video and sound can be played");
    return { file, version: await versions.read(file, versionId) };
  };

  return {
    /** Someone's address for a file, or for an earlier version of it. */
    async ticket(userId, fileId, versionId) {
      tidy();
      const asked = { userId, fileId, versionId };
      const { version } = await versionOf(asked);
      const key = crypto.randomBytes(24).toString("base64url");
      // The one they saw first until they ask again: parts of two versions do not fit.
      tickets.set(key, {
        ...asked,
        blobId: version.blobId,
        until: clock() + LASTS_MS,
      });
      return key;
    },

    /** Someone was removed. An address works without a sign-in, and would go on playing
        what is open to everyone or their own. */
    forgetPerson(userId) {
      for (const [key, ticket] of tickets)
        if (ticket.userId === userId) tickets.delete(key);
    },

    /**
     * What to answer a player.
     *
     * @param range the header, such as "bytes=100-". Without it the answer is the whole
     *   file, which is what "Save video" in the player asks for.
     */
    async read(key, range) {
      const ticket = tickets.get(key);
      if (!ticket || ticket.until <= clock())
        throw new FileError("This address has ended", 404);
      const { file } = await versionOf(ticket);
      const { blobId } = ticket;
      const size = await blobs.sizeOf(blobId);
      if (size === null)
        throw new FileError("Its content could not be found", 404);
      if (!range)
        return { file, status: 200, size, pieces: blobs.pieces(blobId, size) };
      const part = partOf(range, size);
      if (!part)
        return {
          file,
          status: 416,
          contentRange: `bytes */${size}`,
          data: Buffer.alloc(0),
        };
      return {
        file,
        status: 206,
        contentRange: `bytes ${part.from}-${part.to}/${size}`,
        data: await blobs.getPart(blobId, part.from, part.to),
      };
    },
  };
}

/** The bytes to send, both ends included. Players ask for one part at a time. Null when
    the file ends before it. */
export function partOf(range, size) {
  const [, first = "", last = ""] =
    /^bytes=(\d*)-(\d*)$/.exec(range ?? "") ?? [];
  // "-500" means the last 500.
  const from =
    first === "" && last !== "" ? size - Number(last) : Number(first);
  const to = first === "" || last === "" ? size - 1 : Number(last);
  const start = Math.max(0, from);
  if (start >= size || to < start) return null;
  return { from: start, to: Math.min(to, size - 1, start + PART - 1) };
}
