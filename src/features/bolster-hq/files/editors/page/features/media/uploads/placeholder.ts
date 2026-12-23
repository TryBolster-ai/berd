import { addressFor } from "@/features/bolster-hq/files/editors/media/address";
import { sizeText } from "@/features/bolster-hq/files/kinds";
import { iconEl } from "../../inline/common/icons";
import { el } from "../../inline/common/nodeView";
import type { Upload } from "./types";

export interface Placeholder {
  dom: HTMLElement;
  draw: () => void;
  destroy: () => void;
}

/** Where an upload will be, with the picture itself already there while it is sent. */
export function placeholder(
  upload: Upload,
  { retry, cancel }: { retry: () => void; cancel: () => void },
): Placeholder {
  const bar = el("span", "b-upload-part");
  const note = el("span", "b-upload-note");
  const again = el("button", "b-btn b-btn-secondary", "Try again");
  again.type = "button";
  again.addEventListener("click", retry);
  const stop = el("button", "b-tool");
  stop.type = "button";
  stop.title = "Remove";
  stop.setAttribute("aria-label", `Remove ${upload.data.name}`);
  stop.append(iconEl("x", "w-3.5 h-3.5"));
  stop.addEventListener("click", cancel);
  const line = el(
    "div",
    "b-upload-line",
    iconEl(upload.isPicture ? "image" : "file"),
    el("span", "b-upload-name", upload.data.name || "Picture"),
    note,
    again,
    stop,
  );
  const dom = el("div", "b-upload", line, el("div", "b-upload-track", bar));
  dom.contentEditable = "false";
  let release = () => {};
  if (upload.isPicture) {
    const img = el("img", "b-upload-picture");
    img.alt = "";
    let isGone = false;
    release = () => {
      isGone = true;
    };
    addressFor(upload.data, upload.data.type).then(
      (address) => {
        if (isGone) return address.release();
        release = address.release;
        img.src = address.url;
      },
      () => img.remove(),
    );
    // A kind of picture this browser cannot show, such as HEIC.
    img.addEventListener("error", () => img.remove());
    dom.prepend(img);
  }
  const draw = () => {
    const hasFailed = upload.state === "failed";
    dom.classList.toggle("has-failed", hasFailed);
    again.hidden = !hasFailed;
    bar.style.width = `${Math.round(upload.part * 100)}%`;
    note.textContent = hasFailed
      ? (upload.problem ?? "That did not work")
      : upload.state === "waiting"
        ? "Waiting"
        : upload.part < 1
          ? `${Math.round(upload.part * 100)}% of ${sizeText(upload.data.size)}`
          : "Almost there";
    // Said once when it starts or fails, not for each percent.
    dom.setAttribute("role", hasFailed ? "alert" : "group");
    dom.setAttribute("aria-label", `Uploading ${upload.data.name}`);
  };
  draw();
  return {
    dom,
    draw,
    destroy: () => release(),
  };
}
