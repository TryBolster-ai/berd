import { fileApi } from "../api";
import { canDo, type HqFile } from "../types";
import { fileOf } from "../useFiles";
import { drawSmall } from "./drawing";
import { small } from "./drawing/small";
import { previewApi } from "./previewApi";

/* Draws what files look like, and gives that to everyone who may open them. Loaded only
   when there is something to draw. */

/** Someone may not wait for all of a large one, and it would not fit in the memory of a
    phone. A video is not loaded for this. */
const MOST_BYTES = 100_000_000;
const MOST_FOR_A_LIST = 12_000_000;

/** Tells the server, which refuses what is out of date. Nobody hears when it did not
    arrive: the next one who opens the file draws it again. */
async function give(file: HqFile, picture: Blob) {
  if (!canDo(file, "editor") || file.trashed) return;
  await previewApi.give(file.id, file.rev, picture).catch(() => {});
}

/** Draws the file as it was at `file.rev`, unless someone else did in the meantime. */
export async function makePreview(file: HqFile, data: Blob | null) {
  if (data && file.kind !== "video" && data.size > MOST_BYTES) return;
  const now = fileOf(file.id);
  if (now && (now.preview || now.rev !== file.rev)) return;
  const picture = await drawSmall(file, data);
  if (picture) await give(file, picture);
}

/** For an editor that has the file on screen, and so does not need it drawn again.
    @param rev the save that `canvas` shows */
export async function givePreview(
  file: HqFile,
  rev: number,
  canvas: HTMLCanvasElement,
) {
  const picture = await small(canvas);
  if (picture) await give({ ...file, rev }, picture);
}

/** A photo that nobody has drawn yet, such as one from before HQ had previews. It is
    drawn here once, and given to the others when this person may do that. */
export async function drawFromServer(file: HqFile, signal: AbortSignal) {
  if (file.size > MOST_FOR_A_LIST) return null;
  const data = await fileApi.bytes(file.id, undefined, signal);
  const picture = await drawSmall(file, data);
  if (picture) void give(file, picture);
  return picture;
}
