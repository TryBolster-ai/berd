import { fileApi } from "@/features/bolster-hq/files/api";
import { addressEnded } from "@/features/bolster-hq/files/editors/media/addressEnded";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { el } from "../../inline/common/nodeView";
import { whenNear } from "../../inline/common/pictures";

/**
 * Plays video and sound with the browser's own controls: people know them, and they
 * come with speed, captions and full screen.
 *
 * It plays while it loads, so a long video starts as soon as a short one. Nothing is
 * asked for before it comes into sight, and then only how long it is and its first
 * picture. Large files used to wait for a click, as they were fetched whole.
 */
export function player(file: HqFile) {
  const media = document.createElement(
    file.kind === "video" ? "video" : "audio",
  );
  media.controls = true;
  media.preload = "metadata";
  media.setAttribute("aria-label", file.title);
  if (media instanceof HTMLVideoElement) media.playsInline = true;
  const dom = el("div", "b-player", media);
  let since = 0;
  let isGone = false;

  const load = async () => {
    try {
      const address = await fileApi.playAddress(file.id);
      if (isGone) return;
      since = Date.now();
      // Goes on where it was when the last address ended.
      const at = media.currentTime;
      media.src = address;
      if (at) media.currentTime = at;
      dom.replaceChildren(media);
    } catch {
      if (isGone) return;
      const again = el("button", "b-btn b-btn-secondary", "Try again");
      again.type = "button";
      again.addEventListener("click", () => void load());
      dom.replaceChildren(
        el("p", "b-player-problem", "That did not load."),
        again,
      );
    }
  };
  media.addEventListener("error", () => {
    if (isGone) return;
    const isLost = media.error?.code === MediaError.MEDIA_ERR_NETWORK;
    if (addressEnded(isLost, since)) void load();
    else
      dom.replaceChildren(
        el("p", "b-player-problem", "This browser cannot play this file."),
      );
  });
  const wait = whenNear(dom, () => void load());

  return {
    dom,
    stop: () => {
      isGone = true;
      wait();
      media.pause();
      // Lets go of the connection, which a removed player keeps open.
      media.removeAttribute("src");
      media.load();
    },
  };
}
