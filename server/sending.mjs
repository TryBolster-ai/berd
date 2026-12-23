import { pipeline } from "node:stream/promises";

/**
 * Sends a file a piece at a time, as fast as whoever asked can take it. A film of 200 MB
 * used to stay in memory for as long as somebody on a slow connection was fetching it,
 * and a few of those at once stopped HQ for everyone.
 *
 * @param pieces its bytes, in order
 * @param size of all of them together
 */
export async function sendPieces(res, { status, headers, size, pieces }) {
  const rest = pieces[Symbol.asyncIterator]();
  // When it cannot be read there is still an answer that says so.
  const first = await rest.next();
  res.writeHead(status, { ...headers, "Content-Length": size });
  try {
    await pipeline(async function* () {
      if (!first.done) yield first.value;
      yield* { [Symbol.asyncIterator]: () => rest };
    }, res);
  } catch (err) {
    // Whoever asked went away, which is no trouble. Otherwise they see that a part is
    // missing, because the connection ends before the last byte.
    if (err.code !== "ERR_STREAM_PREMATURE_CLOSE")
      console.error("[hq] a file was not sent to its end:", err.message);
  }
}
