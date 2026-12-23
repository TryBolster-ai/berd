import { useEffect, useState } from "react";
import { fileApi } from "../api";
import { addressFor } from "../editors/media/address";
import type { HqFile } from "../types";

/* Small previews for the grid. Pictures are made small in the browser and pages and
   text files show their first lines. Other kinds have only their icon: making a
   picture of a spreadsheet needs its whole editor. */

export type Thumb = { image: string } | { text: string } | null;

const PIXELS = 480;
const MOST_TEXT = 700;
/** Reading more than this for a small picture would slow the list down. */
const MOST_BYTES = 12_000_000;
const MOST_TEXT_BYTES = 300_000;
const KEPT = 300;
const AT_ONCE = 4;

const made = new Map<string, Promise<Thumb>>();
let running = 0;
const waiting: (() => void)[] = [];

/** Only a few at once, so that scrolling through hundreds of pictures does not hold
    up the file someone opens. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE)
    await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

async function shrink(data: Blob): Promise<Thumb> {
  const picture = await createImageBitmap(data);
  const scale = Math.min(1, PIXELS / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  canvas
    .getContext("2d")
    ?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const small = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", 0.8),
  );
  return small ? { image: URL.createObjectURL(small) } : null;
}

const isVector = (file: HqFile) => file.ext === "svg";

async function make(file: HqFile): Promise<Thumb> {
  if (file.kind === "page") {
    const text = (await fileApi.markdown(file.id)).trim();
    return text ? { text: text.slice(0, MOST_TEXT) } : null;
  }
  const data = await fileApi.bytes(file.id);
  if (file.kind === "text")
    return { text: (await data.slice(0, MOST_TEXT).text()).trim() };
  return isVector(file)
    ? { image: (await addressFor(data, "image/svg+xml")).url }
    : shrink(data);
}

const canShow = ({ kind, size }: HqFile) =>
  kind === "page" ||
  (kind === "image" && size <= MOST_BYTES) ||
  (kind === "text" && size <= MOST_TEXT_BYTES);

const keyOf = (file: HqFile) => `${file.id}:${file.rev}`;

function thumbOf(file: HqFile): Promise<Thumb> {
  const key = keyOf(file);
  const had = made.get(key);
  if (had) return had;
  // A picture that cannot be read keeps its icon.
  const thumb = inTurn(() => make(file)).catch(() => null);
  made.set(key, thumb);
  if (made.size > KEPT) {
    const [oldest, gone] = made.entries().next().value ?? [];
    if (oldest && gone) {
      made.delete(oldest);
      void gone.then((t) => t && "image" in t && URL.revokeObjectURL(t.image));
    }
  }
  return thumb;
}

/** Null until there is one, and for files that have none. */
export function useThumb(file: HqFile): Thumb {
  const [thumb, setThumb] = useState<{ key: string; thumb: Thumb } | null>(
    null,
  );
  const key = canShow(file) ? keyOf(file) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key says when it differs
  useEffect(() => {
    if (!key) return;
    let current = true;
    void thumbOf(file).then((t) => current && setThumb({ key, thumb: t }));
    return () => {
      current = false;
    };
  }, [key]);
  // The last one stays while a newer one is made, so it does not blink.
  return thumb?.key.startsWith(`${file.id}:`) ? thumb.thumb : null;
}
