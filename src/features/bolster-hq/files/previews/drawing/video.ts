import { fileApi } from "../../api";
import { filled, lightOf } from "./frame";
import type { Draw } from "./types";

/** Where to look, as a part of the video. Many begin with black, so not right at the
    start, and further on when it is still dark there. */
const PLACES = [0.1, 0.3, 0.6];
/** A long one does not have to be loaded far in. */
const LATEST_S = 30;
const DARK = 0.06;

const until = (player: HTMLVideoElement, event: string, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const end = (settle: () => void) => () => {
      player.removeEventListener(event, done);
      player.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
      settle();
    };
    const done = end(resolve);
    const fail = end(() => reject(new Error("The video cannot be shown")));
    player.addEventListener(event, done);
    player.addEventListener("error", fail);
    signal.addEventListener("abort", fail);
  });

/** One moment of a video, found by the browser's own player. */
export const drawVideo: Draw = async ({ file, data, signal }) => {
  const own = data && URL.createObjectURL(data);
  const player = document.createElement("video");
  // Or what it shows may not be read when HQ's server has an address of its own.
  player.crossOrigin = "anonymous";
  player.muted = true;
  player.playsInline = true;
  player.preload = "auto";
  try {
    player.src = own ?? (await fileApi.playAddress(file.id));
    await until(player, "loadeddata", signal);
    // A recording may not say how long it is.
    const length = Number.isFinite(player.duration) ? player.duration : 0;
    const size = { width: player.videoWidth, height: player.videoHeight };
    if (!size.width || !size.height) return null;
    for (const place of length ? PLACES : []) {
      const found = until(player, "seeked", signal);
      player.currentTime = Math.min(length * place, LATEST_S * place);
      await found;
      const canvas = filled(player, size);
      if (lightOf(canvas).light > DARK) return canvas;
    }
    return filled(player, size);
  } finally {
    // Lets go of it, and stops what is still being fetched.
    player.removeAttribute("src");
    player.load();
    if (own) URL.revokeObjectURL(own);
  }
};
