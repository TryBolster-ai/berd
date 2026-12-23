import { filenameOf } from "@/features/bolster-hq/files/download";
import { KIND_LOOKS, sizeText } from "@/features/bolster-hq/files/kinds";
import type { HqFile } from "@/features/bolster-hq/files/types";
import {
  fileNow,
  NO_ACCESS,
  openHqFile,
  watchFile,
} from "../../inline/common/files";
import { fileIconEl, iconEl } from "../../inline/common/icons";
import { el, nodeView } from "../../inline/common/nodeView";
import { showPicture, whenNear } from "../../inline/common/pictures";
import type { OpenPage } from "../../types";
import { player } from "./player";
import { resizeEdge } from "./resize";
import "./files.css";

const PREVIEW_HEIGHT = 480;
const LEAST_HEIGHT = 160;

/** Which kinds can be read in the page itself. An office file needs its whole editor
    for that, which is more than all of the page. */
export const hasPreview = (file: Pick<HqFile, "kind">) =>
  ["pdf", "image", "video", "audio"].includes(file.kind);

const detailOf = (file: HqFile) =>
  [
    file.ext ? file.ext.toUpperCase() : KIND_LOOKS[file.kind].name,
    ...(file.size ? [sizeText(file.size)] : []),
  ].join(", ");

/** One line with the name of a file, which opens it. */
function card(file: HqFile | undefined): HTMLElement {
  const name = file
    ? file.ext
      ? filenameOf(file)
      : file.title || "Untitled"
    : NO_ACCESS;
  const dom = el(
    "button",
    "b-file-line",
    file ? fileIconEl(file) : iconEl("lock"),
    el("span", "b-file-line-name", name),
    el(
      "span",
      "b-file-line-detail",
      file ? (file.trashed ? "In the trash" : detailOf(file)) : "",
    ),
  );
  dom.type = "button";
  dom.disabled = !file;
  if (file) dom.addEventListener("click", (e) => openHqFile(file.id, e));
  return dom;
}

interface Shown {
  dom: HTMLElement;
  stop: () => void;
}

/** What a file looks like, when it comes into sight. */
function preview(file: HqFile, page: OpenPage): Shown {
  const box = el("div", `b-file-preview is-${file.kind}`);
  let stop = () => {};
  if (file.kind === "video" || file.kind === "audio") {
    const shown = player(file);
    box.append(shown.dom);
    stop = shown.stop;
  } else if (file.kind === "image") {
    const img = el("img");
    img.alt = file.title;
    box.append(img);
    stop = showPicture(img, `hq-file:${file.id}`);
  } else {
    // Its viewer has buttons and keys of its own.
    box.dataset.ownEvents = "";
    let isGone = false;
    const wait = whenNear(box, () => {
      void import("./viewer").then(({ mountViewer }) => {
        if (!isGone) stop = mountViewer(box, file, page);
      });
    });
    stop = () => {
      isGone = true;
      wait();
    };
  }
  return { dom: box, stop: () => stop() };
}

/** Any file in the page, as a line to open it or with what is in it. A video goes on
    playing while someone renames or moves the file: what is in it is only drawn again
    when that is different. */
export const fileView = (page: OpenPage) =>
  nodeView(page, (tools) => {
    let line: HTMLElement = el("div", "b-file-line is-waiting");
    const dom = el("div", "b-file-block", line);
    let unwatch = () => {};
    let watched = "";
    let body: Shown | null = null;
    let shown = "";
    /** A document has a height people choose. A picture has the one it needs. */
    let isTall = false;
    let height = 0;

    const setHeight = () => {
      if (!body || !isTall) return;
      const own = Number(tools.node().attrs.height);
      body.dom.style.height = `${own || PREVIEW_HEIGHT}px`;
    };
    const edge = (box: HTMLElement) =>
      resizeEdge({
        label: "Drag to resize",
        className: "is-bottom",
        onStart: () => {
          height = box.offsetHeight;
          dom.classList.add("is-resizing");
        },
        onMove: ({ y }) => {
          box.style.height = `${Math.max(LEAST_HEIGHT, height + y)}px`;
        },
        onEnd: () => {
          dom.classList.remove("is-resizing");
          tools.change({ height: box.offsetHeight });
        },
        onReset: () => tools.change({ height: null }),
      });

    const showBody = (file: HqFile | undefined) => {
      const isOpen =
        file &&
        !file.trashed &&
        hasPreview(file) &&
        tools.node().attrs.view === "preview";
      const next = isOpen ? `${file.id}:${file.versionId}` : "";
      if (next === shown) return;
      shown = next;
      body?.stop();
      body?.dom.remove();
      body = isOpen ? preview(file, page) : null;
      if (!isOpen || !body) return;
      isTall = file.kind === "pdf";
      dom.append(body.dom);
      if (isTall && !page.readOnly) body.dom.append(edge(body.dom));
    };
    const show = (file: HqFile | undefined, known: boolean) => {
      const next =
        file || known ? card(file) : el("div", "b-file-line is-waiting");
      line.replaceWith(next);
      line = next;
      showBody(file);
      setHeight();
    };

    return {
      dom,
      draw({ attrs }) {
        dom.dataset.view = String(attrs.view ?? "card");
        const id = String(attrs.id ?? "");
        if (id === watched) return show(...fileNow(id));
        watched = id;
        unwatch();
        unwatch = watchFile(id, show);
      },
      destroy: () => {
        unwatch();
        body?.stop();
      },
    };
  });
