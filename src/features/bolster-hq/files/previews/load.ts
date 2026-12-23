import { readText } from "../editors/text/encoding";
import type { HqFile } from "../types";
import { isPlainText } from "./kinds";
import { createLine, dropped } from "./line";
import { previewApi } from "./previewApi";
import type { PageLine, Preview } from "./types";

/** Few enough to leave room for the file that someone opens meanwhile. A browser has
    six connections to a server, and HQ's own messages hold one. */
const inTurn = createLine(4);
/** For whole photos, which only happens when there is no preview yet: one comes in while
    the other is drawn. */
const inPairs = createLine(2);

/** Whoever has just put a photo here is most likely making its preview. */
const JUST_NOW_MS = 60_000;
const PATIENCE_MS = 8_000;

/** The only two that a preview can be. An SVG could hold scripts. */
const DRAWN_AS = ["image/webp", "image/jpeg"];

/** The server cuts a long text anywhere, also in the middle of a letter. With half a
    letter in it, all of it would be read as if it were in an old encoding. */
function withoutHalfLetter(bytes: Uint8Array) {
  let end = bytes.length;
  while (end > 0 && (bytes[end - 1] & 0xc0) === 0x80) end -= 1;
  return bytes.subarray(0, Math.max(0, end - 1));
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(dropped());
    });
  });

/** Whether there is, or can be, something to show. Others keep their icon until
    somebody who may change them opens them. */
export const canLoad = (file: HqFile) =>
  Boolean(file.preview) ||
  file.kind === "page" ||
  file.kind === "image" ||
  isPlainText(file);

/** Another one for everything that looks different. */
export const nameOf = (file: HqFile) =>
  `${file.id}:${file.preview ?? file.rev}`;

/** Null when there is nothing to see, such as in an empty page. */
export async function load(
  file: HqFile,
  signal: AbortSignal,
): Promise<Preview | null> {
  if (file.preview || file.kind !== "image")
    return inTurn(() => start(file, signal), signal);
  if (Date.now() - Date.parse(file.updatedAt) < JUST_NOW_MS)
    await pause(PATIENCE_MS, signal);
  const { drawFromServer } = await import("./making");
  const picture = await inPairs(() => drawFromServer(file, signal), signal);
  return picture && { is: "picture", data: picture };
}

async function start(
  file: HqFile,
  signal: AbortSignal,
): Promise<Preview | null> {
  const res = await previewApi.get(file.id, file.preview ?? file.rev, signal);
  if (file.kind === "page") {
    const { lines } = (await res.json()) as { lines: PageLine[] };
    return lines.length ? { is: "page", lines } : null;
  }
  if (isPlainText(file)) {
    const bytes = new Uint8Array(await res.arrayBuffer());
    const isAll = bytes.length >= file.size;
    const { text } = readText(isAll ? bytes : withoutHalfLetter(bytes));
    return text.trim() ? { is: "text", text } : null;
  }
  const data = await res.blob();
  // Changed in this very moment, and nobody has drawn the new one.
  return DRAWN_AS.includes(data.type) ? { is: "picture", data } : null;
}
