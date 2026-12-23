import { fileApi } from "@/features/bolster-hq/files/api";
import { addressFor } from "@/features/bolster-hq/files/editors/media/address";
import { readWebPicture } from "./web";

/* The pictures in a page. HQ gives their bytes only to someone who is signed in, so
   an <img> cannot ask for them by address. They are read once and shown from memory
   for as long as something shows them, and a while after. */

export const HQ_PICTURE = "hq-file:";
/** Seen again soon when someone goes back to a page. */
const KEPT = 40;

interface Loaded {
  url: Promise<string>;
  users: number;
}
const loaded = new Map<string, Loaded>();

const read = (src: string): Promise<Blob> =>
  src.startsWith(HQ_PICTURE)
    ? fileApi.bytes(src.slice(HQ_PICTURE.length))
    : readWebPicture(src);

function tidy() {
  const idle = [...loaded].filter(([, l]) => l.users === 0);
  for (const [src, { url }] of idle.slice(0, Math.max(0, idle.length - KEPT))) {
    loaded.delete(src);
    void url.then(URL.revokeObjectURL, () => {});
  }
}

/** An address for the picture that works in an <img>. Call `release` when nothing
    shows it any more. */
export function pictureUrl(src: string): {
  url: Promise<string>;
  release: () => void;
} {
  // Made here, such as a picture that is being uploaded.
  if (src.startsWith("blob:"))
    return { url: Promise.resolve(src), release: () => {} };
  let entry = loaded.get(src);
  if (!entry) {
    entry = {
      url: read(src)
        .then((data) => addressFor(data, data.type))
        .then((address) => address.url),
      users: 0,
    };
    // Tried again the next time someone asks.
    entry.url.catch(() => loaded.delete(src));
  } else loaded.delete(src);
  // At the end, so that the ones not used for longest go first.
  loaded.set(src, entry);
  const mine = entry;
  mine.users += 1;
  let released = false;
  return {
    url: mine.url,
    release: () => {
      if (released) return;
      released = true;
      mine.users -= 1;
      tidy();
    },
  };
}

/** Runs when the element is about to be scrolled to, so that a page with a hundred
    pictures loads the first few. */
export function whenNear(el: Element, run: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    run();
    return () => {};
  }
  const watch = new IntersectionObserver(
    (seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      watch.disconnect();
      run();
    },
    { rootMargin: "800px" },
  );
  watch.observe(el);
  return () => watch.disconnect();
}

/** Puts a picture in an <img>. Returns what lets go of it. */
export function showPicture(
  img: HTMLImageElement,
  src: string,
  { onFail }: { onFail?: () => void } = {},
): () => void {
  let release = () => {};
  let gone = false;
  const stop = whenNear(img, () => {
    const picture = pictureUrl(src);
    release = picture.release;
    picture.url.then(
      (url) => {
        if (!gone) img.src = url;
      },
      () => {
        if (!gone) onFail?.();
      },
    );
  });
  return () => {
    gone = true;
    stop();
    release();
  };
}
