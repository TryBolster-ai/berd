import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { KIND_LOOKS } from "@/features/bolster-hq/files/kinds";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { HQ_PICTURE, showPicture } from "./pictures";

/* Blocks are plain elements and not React, because an editor with many React blocks
   breaks (tiptap#7811). HQ's icons are React, so each is drawn once here and blocks
   get copies of it. */

const NAMES: FaIconName[] = [
  "caretRight",
  "code",
  "external",
  "globe",
  "image",
  "link",
  "lock",
  "refresh",
  "sigma",
  "trash",
  "undo",
  "warning",
  "x",
  ...Object.values(KIND_LOOKS).map((look) => look.icon),
];

const drawn = new Map<FaIconName, Element>();
const host = document.createElement("div");
const root = createRoot(host);
const names = [...new Set(NAMES)];
flushSync(() =>
  root.render(names.map((n) => <FaIcon key={n} name={n} className="" />)),
);
names.forEach((name, i) => {
  drawn.set(name, host.children[i].cloneNode(true) as Element);
});
root.unmount();

/** An icon from the list above, as an element of its own. */
export function iconEl(name: FaIconName, className = "w-4 h-4"): Element {
  const icon = drawn.get(name)?.cloneNode(true) as Element | undefined;
  if (!icon) return document.createElement("span");
  icon.setAttribute("class", `${icon.getAttribute("class")} ${className}`);
  return icon;
}

/** What stands for a file: its emoji, its own picture or the icon of its kind. The
    picture is never let go of: it is small, and the same few come back in many places. */
export function fileIconEl(file: Pick<HqFile, "icon" | "kind">): Element {
  if (file.icon?.startsWith(HQ_PICTURE)) {
    const img = document.createElement("img");
    img.className = "b-file-face";
    img.alt = "";
    showPicture(img, file.icon);
    return img;
  }
  if (file.icon) {
    const face = document.createElement("span");
    face.className = "b-file-face";
    face.setAttribute("aria-hidden", "true");
    face.textContent = file.icon;
    return face;
  }
  const { icon, color } = KIND_LOOKS[file.kind];
  const el = iconEl(icon) as SVGElement;
  el.style.color = color;
  return el;
}
