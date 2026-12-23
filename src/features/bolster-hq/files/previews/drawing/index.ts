import { loadTwice } from "../../../lib/loadTwice";
import type { HqFile } from "../../types";
import { drawerOf } from "../kinds";
import { createLine, dropped } from "../line";
import { small } from "./small";

const TOO_LONG_MS = 20_000;

/** One at a time: it is work for the same processor that someone is typing on. */
const inTurn = createLine(1);
const inWork = new Map<string, Promise<Blob | null>>();
/** Not tried again for as long as HQ is open. */
const broken = new Set<string>();

async function draw(file: HqFile, data: Blob | null) {
  const drawer = drawerOf(file);
  if (!drawer) return null;
  const run = await loadTwice(drawer);
  const signal = AbortSignal.timeout(TOO_LONG_MS);
  // Not every engine stops when it is told to, or says that it did.
  const tooLong = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(dropped())),
  );
  const canvas = await Promise.race([run({ file, data, signal }), tooLong]);
  return canvas && small(canvas);
}

/** What is in a file as a small picture, or null when it cannot be drawn. Whoever asks
    while it is being drawn gets the same one. */
export function drawSmall(file: HqFile, data: Blob | null) {
  const key = `${file.id}:${file.rev}`;
  if (broken.has(key)) return Promise.resolve(null);
  const had = inWork.get(key);
  if (had) return had;
  const work = inTurn(() => draw(file, data))
    .catch(() => null)
    .then((picture) => {
      if (!picture) broken.add(key);
      return picture;
    })
    .finally(() => inWork.delete(key));
  inWork.set(key, work);
  return work;
}
